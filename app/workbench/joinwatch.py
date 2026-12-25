"""Collector-only Windows listener. The notification process receives no keys or grants."""
import os,sys,time,subprocess,threading,json,queue,contextlib
from datetime import datetime,timedelta
from pathlib import Path
ROOT=Path(__file__).resolve().parent
if __name__=='__main__':sys.path[:0]=[str(ROOT),str(ROOT.parent/'TD')]
import appdb as a,teamsync as net,syncdesk as desk
INTERVAL=8

def owner():
    u=a.user('')
    if u and u['role']=='owner' and u['id']==1:return u
def fingerprint(row):
    return net.sha((row['id']+'|'+row['ticket']).encode())
def read():
    try:
        doc=json.loads((a.DATA/'join-alerts.json').read_text('utf8'))
        if isinstance(doc,dict) and isinstance(doc.get('later'),dict):return doc
    except (ValueError,OSError):pass
    return {'later':{}}
def review(u):
    if u['role']!='owner' or u['id']!=1 or not desk.collector():raise PermissionError()
    go=a.DATA/'join-review'
    try:
        recent=0<=time.time()-go.stat().st_mtime<1800
        go.unlink()
        return recent
    except OSError:return False
def open_ark():
    exe=desk.home()/'PathPony.exe'
    if not exe.is_file():raise FileNotFoundError()
    net.atomic(a.DATA/'join-review',b'open')
    subprocess.Popen([str(exe)],cwd=str(exe.parent),close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW)
class Dialog:
    def __init__(self,row,total,restricted):
        self.row=row
        self.key=fingerprint(row)
        self.restricted=restricted
        self.events=queue.Queue()
        self.done=False
        self.visible=False
        self.process=subprocess.Popen([str(ROOT/'native/JoinNotice.exe')],cwd=ROOT,
            creationflags=subprocess.CREATE_NO_WINDOW,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            text=True,encoding='utf8',errors='replace',bufsize=1)
        fields=['login','','',''] if restricted else ['device',row['name'],row['id'][:8].upper(),datetime.fromisoformat(row['at']).astimezone(a.CN).strftime('%m-%d %H:%M')]
        self.send('\t'.join(fields+[str(total)]))
        threading.Thread(target=self.listen,daemon=True).start()
    def listen(self):
        for line in self.process.stdout:self.events.put(line.strip())
    def send(self,message):
        try:self.process.stdin.write(message+'\n');self.process.stdin.flush()
        except (OSError,ValueError):pass
    def finish(self,message='close'):
        self.done=True
        self.send(message)
    def closed(self):return self.process.poll() is not None
    def event(self,timeout):
        try:return self.events.get(timeout=max(0,timeout))
        except queue.Empty:return ''

class Monitor:
    def __init__(self):
        self.current=None;self.record=read()
        self.rows=[];self.failed=0
    def write(self,status):
        self.record.update(checked=a.stamp(),status=status,pending=len(self.rows),display=bool(self.current and self.current.visible and not self.current.done))
        net.atomic(a.DATA/'join-alerts.json',a.pack(self.record).encode())
    def held(self,r):
        return fingerprint(r) in self.record['later']
    def snooze(self,row):
        self.record['later'][fingerprint(row)]=int(time.time())
    def fetch(self):
        return net.pending_list(net.private('internet.host'))
    def refresh(self,rows=None):
        self.rows=sorted(self.fetch() if rows is None else rows,key=lambda v:v['at'])
        self.record['later']={k:v for k,v in self.record['later'].items() if type(v)==int and v>time.time()-8*86400}
        self.record['lastOk']=a.stamp()
        self.record.pop('error',None)
        restricted=not bool(owner())
        if self.current:
            d=self.current
            if not d.done and not any(fingerprint(x)==d.key for x in self.rows):d.finish('这条申请已处理或已失效。')
            elif not d.done and d.restricted!=restricted:d.finish()
            if d.closed():self.current=None
        if self.current is None:
            fresh=next((x for x in self.rows if not self.held(x)),None)
            if fresh:self.current=Dialog(fresh,len(self.rows),restricted)
        self.failed=0
        self.write('online')
    def handle(self,cmd):
        d=self.current
        if not d or d.done or not cmd:return
        if cmd=='visible':
            d.visible=True;self.record['shown']=a.stamp();self.write('online');return
        if not d.visible:return
        if cmd=='later':
            self.snooze(d.row);d.finish();self.write('online');return
        if cmd=='open' and d.restricted:
            try:open_ark()
            except OSError:d.send('retry\t暂时无法打开PathPony，请稍后重试。');return
            for row in self.rows:self.snooze(row)
            d.finish();self.write('online');return
        if cmd not in ('add','refuse') or d.restricted:return
        u=owner()
        if not u:d.finish('登录状态已变化，请在PathPony内重新确认。');return
        item=d.row
        try:
            net.dispatch(u,dict(action=cmd,id=item['id'][:20],ticket=item['ticket'][:24],confirmed=True),authorize=owner)
        except PermissionError:
            d.finish('登录状态已变化，请在PathPony内重新确认。');return
        except ValueError as e:
            if '已失效' in str(e):d.finish('申请已处理或已失效。')
            else:d.send('retry\t未能确认处理结果，请核对网络后重试，或在「设备授权」中查看。')
            return
        except Exception:
            d.send('retry\t处理未完成，请在PathPony的「数据采集」中核对。');return
        self.rows=[x for x in self.rows if fingerprint(x)!=d.key]
        self.snooze(item);self.record['handled']=a.stamp()
        if cmd=='add':
            d.finish('已同意。正在同步授权，联网后成员端会自动更新。')
            # Upload separately so a slow transfer never blocks the next approval.
            threading.Thread(target=self.publish,daemon=True).start()
        else:d.finish('已拒绝这台设备的申请。')
        self.write('online')
    @staticmethod
    def publish():
        try:
            for _ in range(6):
                net.cycle()
                if net.state().get('phase')=='online':return
                time.sleep(4)
        except Exception:pass
    def run(self):
        # Keep network latency off the desktop action path.
        results=queue.Queue()
        pending=False
        generation=0
        def poll(turn):
            try:results.put((turn,self.fetch(),None))
            except Exception as e:results.put((turn,None,e))
        due=0.
        while (a.DATA/'internet.host').exists():
            try:
                now=time.monotonic()
                if not results.empty():
                    turn,rows,error=results.get_nowait()
                    pending=False
                    if turn==generation:
                        if error:raise error
                        self.refresh(rows)
                        due=max(due,now+1)
                if now>=due and not pending:
                    threading.Thread(target=poll,args=(generation,),daemon=True).start()
                    pending=True
                    due=now+INTERVAL
                d=self.current
                if d:
                    cmd=d.event(.35)
                    if cmd:
                        self.handle(cmd)
                        if d.done:generation+=1
                    if d.closed():
                        self.current=None
                        if d.done:due=0
                        elif not d.visible:raise OSError('popup')
                else:time.sleep(.3 if pending else max(.1,min(1,due-time.monotonic())))
            except Exception as exc:
                self.failed+=1
                self.record['error']=type(exc).__name__
                with contextlib.suppress(Exception):self.write('offline')
                due=time.monotonic()+min(60,INTERVAL*min(self.failed,6))
                time.sleep(.5)
def register():
    import tempfile,re
    from xml.sax.saxutils import escape
    exe=ROOT.parent/'TD/runtime/python/pythonw.exe'
    if not exe.is_file() or not (ROOT/'native/JoinNotice.exe').is_file():raise FileNotFoundError()
    name='Ark3-DeviceAlerts-'+net.sha(str(a.DATA.resolve()).casefold().encode())[:18]
    tool=Path(os.environ['SystemRoot'])/'System32/schtasks.exe'
    # Limit the trigger and principal to this Windows user's interactive session.
    # Registering an all-users logon task may require elevated privileges.
    raw=subprocess.check_output([str(tool.with_name('whoami.exe')),'/user','/fo','csv','/nh'],
        timeout=10,creationflags=subprocess.CREATE_NO_WINDOW)
    match=re.search(rb'S-1-\d+(?:-\d+)+',raw)
    if not match:raise OSError('无法识别当前 Windows 账号。')
    sid=match.group().decode('ascii')
    start=(datetime.now(a.CN)+timedelta(minutes=1)).replace(microsecond=0).isoformat()
    xml=f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{sid}</UserId></LogonTrigger>
<TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
<StartBoundary>{start}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
<Principals><Principal id="Author"><UserId>{sid}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
<Actions Context="Author"><Exec><Command>{escape(str(exe))}</Command><Arguments>-I -B -X utf8 "{escape(str(ROOT/'joinwatch.py'))}" --listen</Arguments><WorkingDirectory>{escape(str(ROOT))}</WorkingDirectory></Exec></Actions></Task>"""
    with tempfile.TemporaryDirectory(dir=a.DATA) as tmp:
        path=Path(tmp)/'alerts.xml';path.write_text(xml,'utf16')
        for args in [['/Create','/TN',name,'/XML',str(path),'/F'],['/Query','/TN',name]]:
            r=subprocess.run([str(tool),*args],capture_output=True,timeout=12,creationflags=0x08000000)
            if r.returncode:raise OSError(r.stderr.decode('mbcs',errors='replace')[:220])
    return name
if __name__=='__main__':
    desk.startup()
    if not desk.collector() or not (a.DATA/'internet.host').is_file() or 'ARK_MATRIX_PATH' in os.environ:raise SystemExit(2)
    if sys.argv[1:]==['--register']:print(register())
    elif sys.argv[1:]==['--listen']:
        with net.file_lock('join-watcher.lock',False) as got:
            if got:Monitor().run()
