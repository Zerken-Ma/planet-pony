"""Explicitly confirmed RunningHub jobs. Never store API keys, remote URLs or prompt text."""
import hashlib, http.client, json, os, re, secrets, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlsplit
import appdb as db
import motion

HOST = 'www.runninghub.cn'
CREATE = '/openapi/v2/bytedance/seedance-2.5-token/multimodal-video'
UPLOAD = '/openapi/v2/media/upload/binary'
QUERY = '/openapi/v2/query'
MB = 1024 * 1024
_gate = threading.RLock()
_active = set()
_fields = 'key,task,lane,shot,state,message,taskId,changed,seconds'
_id = re.compile(r'[\w.-]{1,120}', re.ASCII)

def _schema(c):
    c.execute('''CREATE TABLE IF NOT EXISTS motion_remote(
      uid INTEGER, board TEXT, key TEXT PRIMARY KEY, task TEXT, lane INTEGER, shot TEXT,
      fingerprint TEXT, state TEXT, message TEXT, taskId TEXT, changed TEXT, seconds INTEGER)''')
    c.execute('CREATE INDEX IF NOT EXISTS motion_remote_member ON motion_remote(uid,board)')
    c.execute("CREATE UNIQUE INDEX IF NOT EXISTS motion_remote_id ON motion_remote(uid,taskId) WHERE taskId<>''")

def _mark(key, state, message, task_id=None):
    with db.connection(True) as c:
        c.execute("UPDATE motion_remote SET state=?,message=?,changed=?,taskId=coalesce(?,taskId) WHERE key=?",
                  (state, message, db.stamp(), task_id, key))

def _https(url):
    if not isinstance(url,str) or len(url)>8192 or re.search(r'[\s\\]',url):
        raise ValueError('视频链接格式异常。')
    u=urlsplit(url)
    h=u.hostname or ''
    # Only provider URLs and its object-storage endpoints. Do not follow redirects.
    allowed=h.endswith(('.runninghub.cn','.runninghub.ai','.runninghub.com','.runninghub.com.cn',
                        '.myqcloud.com','.aliyuncs.com','.volces.com','.byteimg.com','.volccdn.com'))
    if not allowed or u.scheme!='https' or u.username is not None or u.port not in (None,443) or u.fragment:
        raise ValueError('请到平台核对来源并手动导入。')
    return h, (u.path or '/')+('?'+u.query if u.query else '')

def _request(path, token, data):
    con=http.client.HTTPSConnection(HOST,timeout=90)
    try:
        auth={'Authorization':'Bearer '+token,'Accept':'application/json'}
        if path==UPLOAD:
            b='Ark'+secrets.token_hex(20)
            ext=data.suffix.lower().lstrip('.')
            mime={'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','webp':'image/webp','mp4':'video/mp4'}[ext]
            pre=(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="input.{ext}"\r\nContent-Type: {mime}\r\n\r\n').encode()
            end=('\r\n--'+b+'--\r\n').encode()
            with data.open('rb') as stream:
                n=os.fstat(stream.fileno()).st_size
                con.putrequest('POST',path)
                for k,v in auth.items():con.putheader(k,v)
                con.putheader('Content-Type','multipart/form-data; boundary='+b)
                con.putheader('Content-Length',str(n+len(pre)+len(end)))
                con.endheaders()
                con.send(pre)
                con.send(stream)
                con.send(end)
        else:
            auth['Content-Type']='application/json'
            con.request('POST',path,db.pack(data).encode(),auth)
        r=con.getresponse()
        if r.status!=200:raise ValueError('远端请求未通过。')
        doc=json.loads(r.read(MB+1))
        if not isinstance(doc,dict):raise ValueError('返回格式错误。')
        return doc
    finally:
        con.close()

def _upload(token, file):
    response=_request(UPLOAD,token,Path(file))
    url=response['data']['download_url']
    _https(url)
    return url

def _download(url,file):
    host,path=_https(url)
    con=http.client.HTTPSConnection(host,timeout=60)
    try:
        con.request('GET',path,headers={'Accept':'video/*,application/octet-stream'})
        r=con.getresponse()
        size=int(r.getheader('Content-Length','0'))
        if r.status!=200 or size>300*MB or size<0:raise ValueError('链接不可用或文件过大。')
        total=0
        stop=time.monotonic()+240
        with file.open('xb') as f:
            while block:=r.read(256*1024):
                total+=len(block)
                if total>300*MB or time.monotonic()>stop:raise ValueError('下载超限。')
                if not f.tell() and block[4:8]!=b'ftyp':raise ValueError('未返回 MP4 文件。')
                f.write(block)
        if not total or size and total!=size:raise ValueError('视频未完整下载。')
    finally:
        con.close()

def _inputs(space,p):
    if p.get('consent') is not True:raise ValueError('请确认外发授权和计费。')
    s=motion.sources(space,p['task'])
    if any(s[k]!=p.get(k) for k in ('task','id','shot','lane','revision')):
        raise ValueError('分镜或素材已变更，请重新确认。')
    duration=s['clip']['duration']
    if not 3.95<=duration<=15.05:raise ValueError('云端动作片段需为 4 至 15 秒。')
    for field in ('video','person','scene'):
        if field=='scene' and not s.get(field):continue
        f=Path(s[field])
        video=field=='video'
        if f.suffix.lower() not in (('.mp4',) if video else ('.png','.jpg','.jpeg','.webp')) or not 0<f.stat().st_size<=(50 if video else 10)*MB:
            raise ValueError('请检查素材格式，视频限 50 MB，图片限 10 MB。')
    return s

def _start(uid,space,p):
    s=_inputs(space,p)
    seconds=round(s['clip']['duration'])
    # Match actual upload bytes across repeated preparation, even when the board was resaved.
    images=[]
    for name in ('person','scene'):
        if s.get(name):
            with Path(s[name]).open('rb') as f:images.append(hashlib.file_digest(f,'sha256').hexdigest())
    fp=hashlib.sha256(db.pack([CREATE,s['clip']['sha256'],images,s['prompt'],seconds,s['audio']=='model']).encode()).hexdigest()
    key=secrets.token_hex(16)
    with db.connection(True) as c:
        prior=c.execute("""SELECT task,state FROM motion_remote WHERE uid=? AND board=?
            AND (task=? OR (shot=? AND fingerprint=?)) AND state<>'failed'""",
            (uid,s['id'],s['task'],s['shot'],fp)).fetchone()
        if prior:raise ValueError('该分镜已有相同任务，请查看原任务或续查，避免重复扣费。')
        c.execute('INSERT INTO motion_remote VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
            (uid,s['id'],key,s['task'],s['lane'],s['shot'],fp,'uploading','正在上传已确认素材','',db.stamp(),seconds))
    return key,s,seconds

def _send(space,p,key,s,seconds,token):
    try:
        images=[_upload(token,s['person'])]
        if s.get('scene'):images.append(_upload(token,s['scene']))
        video=_upload(token,s['video'])
        now=_inputs(space,p)
        if s['fingerprint']!=now['fingerprint']:raise ValueError('素材版本变化')
        prompt='让参考图1中的主体复现参考视频1的动作、姿态、节奏和运镜，保持主体外观稳定。'
        if len(images)>1:prompt+='参考图2提供场景和构图。'
        payload=dict(prompt=prompt+(s['prompt'] or '')[:2000],imageUrls=images,videoUrls=[video],
                     resolution='720p',duration=str(seconds),ratio='adaptive',generateAudio=s['audio']=='model')
    except Exception:
        _mark(key,'failed','准备或上传中断，尚未提交生成。请检查素材版本、网络及密钥。')
        return
    # Persist intent before POST. A lost acknowledgement must never lead to a second POST.
    _mark(key,'submitting','已发起生成，等待平台返回编号。')
    try:
        resp=_request(CREATE,token,payload)
        ident=str(resp.get('taskId') or '')
        if _id.fullmatch(ident):
            _mark(key,'running','平台已接收，请续查结果。',ident)
        elif str(resp.get('status')).upper() in ('FAILED','FAILURE'):
            _mark(key,'failed','平台拒绝生成，请核对授权、余额及素材要求。')
        else:raise ValueError('缺少任务号')
    except Exception:
        _mark(key,'unknown','未确认平台是否已接单。请核对平台订单，绑定原任务号后续查，切勿重复提交。')

def _poll(space,job,token,ident,bind):
    key=job['key']
    try:
        result=_request(QUERY,token,{'taskId':ident})
        state=str(result['status']).upper()
        if str(result.get('taskId') or ident)!=ident or not state:raise ValueError('任务编号不符')
        if bind:
            if str(result.get('taskId'))!=ident or state not in ('SUCCESS','RUNNING','QUEUED','PENDING','WAITING','FAILED'):
                raise ValueError('未核实编号')
            _mark(key,'running','已关联平台任务。',ident)
    except Exception:
        if bind:raise ValueError('未能确认任务编号，请核对平台记录和密钥。') from None
        _mark(key,'retry','查询暂不可用，请使用原密钥续查，无需再次生成。')
        return
    if state in ('FAILED','FAILURE','CANCELED','CANCELLED'):
        _mark(key,'failed','平台返回失败或已取消，请在 RunningHub 核对原因与计费。')
    elif state=='SUCCESS':
        _mark(key,'downloading','已生成，正在取回并校验视频。')
        try:
            url=next(r['url'] for r in result['results'] if isinstance(r,dict) and r.get('url') and
                     (str(r.get('outputType','')).lower() in ('mp4','video','video/mp4') or
                      urlsplit(r['url']).path.lower().endswith('.mp4')))
            folder=motion.media_dir(space,job['task'])
            with tempfile.TemporaryDirectory(prefix='motion-',dir=folder) as temp:
                dest=Path(temp)/'candidate.mp4'
                _download(url,dest)
                motion.accept(space,job['task'],dest,source='cloud')
        except Exception:
            _mark(key,'retry','已生成，取回或校验失败。可续查或从平台下载后手动导入原任务。')
            return
        _mark(key,'ready','成片已取回，请对比审片。')
    elif state in ('RUNNING','WAITING','QUEUED','PENDING','PROCESSING'):
        _mark(key,'running','平台排队或生成中。')
    else:
        _mark(key,'retry','暂未取得明确结果，请核对平台记录或稍后续查。')

def dispatch(u,p,space):
    uid=u['id']
    if u.get('role') not in ('owner','staff') or uid!=space.MEMBER_ID:raise PermissionError()
    board=p.get('id')
    if not isinstance(board,str) or not board or len(board)>150:raise ValueError('请先保存画布。')
    op=p.get('op','status')
    configured=os.environ.get('ARK_RUNNINGHUB_API_KEY','').strip() if u['role']=='owner' else ''
    with _gate,db.connection(True) as c:
        _schema(c)
        motion.schema(c)
        # Importing a result by hand also ends automatic download retries for that task.
        imported=c.execute("""SELECT r.key,t.doc FROM motion_remote r JOIN motion_tasks t
            ON r.uid=t.uid AND r.task=t.task AND r.board=t.board
            WHERE r.uid=? AND r.board=? AND r.state IN ('running','retry','downloading')""",(uid,board)).fetchall()
        for k,local in imported:
            if k not in _active and json.loads(local).get('result'):
                c.execute("UPDATE motion_remote SET state='ready',message='已有本机成片，已停止取回。' WHERE key=?",(k,))
        # Only jobs whose local worker disappeared need recovery after an app restart.
        for j in c.execute("SELECT key,state FROM motion_remote WHERE uid=? AND board=? AND state IN ('uploading','submitting','downloading')",(uid,board)).fetchall():
            if j['key'] in _active:continue
            state,msg={'uploading':('failed','上传中断，未提交生成。'),
                       'submitting':('unknown','提交中断，请核对平台记录并绑定任务号。'),
                       'downloading':('retry','下载中断，请续查原任务。')}[j['state']]
            c.execute('UPDATE motion_remote SET state=?,message=? WHERE key=?',(state,msg,j['key']))
    if op!='status':
        token=p.get('apiKey') or configured
        if not isinstance(token,str) or not re.fullmatch(r'[!-~]{6,512}',token):raise ValueError('请填写有效的 RunningHub API Key。')
        with _gate:
            if len(_active)>=3:raise ValueError('已有三组正在处理，请稍后再试。')
            if op=='submit':
                key,s,seconds=_start(uid,space,p)
            elif op in ('bind','query'):
                with db.connection() as c:
                    j=c.execute('SELECT * FROM motion_remote WHERE uid=? AND board=? AND key=?',(uid,board,p.get('key'))).fetchone()
                if not j:raise ValueError('找不到该任务。')
                key=j['key']
                if key in _active:raise ValueError('正在处理，请稍后查看。')
                if op=='bind':
                    ident=str(p.get('taskId') or '').strip()
                    if j['state']!='unknown' or j['taskId'] or not _id.fullmatch(ident):raise ValueError('请确认未知任务的原始编号。')
                elif j['state'] in ('retry','running') and j['taskId']:ident=j['taskId']
                else:raise ValueError('当前任务无需续查。')
            else:raise ValueError('不支持的云端操作。')
            _active.add(key)
        try:
            if op=='submit':_send(space,p,key,s,seconds,token)
            else:_poll(space,j,token,ident,op=='bind')
        finally:
            with _gate:_active.discard(key)
    with db.connection() as c:
        jobs=db.query(c,'SELECT '+_fields+' FROM motion_remote WHERE uid=? AND board=? ORDER BY rowid DESC',(uid,board))
    return dict(configured=bool(configured),jobs=jobs)
