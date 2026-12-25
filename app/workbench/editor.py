import math,subprocess,secrets,tempfile,creative
from appdb import *
from web import server
from concurrent.futures import ThreadPoolExecutor

workers=ThreadPoolExecutor(max_workers=1)
bin_dir=ROOT.parent/'TD'/'runtime'/'ffmpeg'
def path_of(raw,space=server):
    if not isinstance(raw,(str,Path)) or str(raw).replace('/',chr(92)).startswith(chr(92)*2) or not Path(raw).is_absolute():
        raise ValueError('请使用本机已导入视频。')
    p=Path(raw).resolve(strict=True)
    if not p.is_file() or not any(p.is_relative_to(b.resolve()) for b in space._FILE_ROOTS) or p.suffix.lower() not in space.VIDEO_EXT:raise ValueError('只支持已导入视频和 视频工具 成品。')
    return p
def probe(p):
    data=json.loads(subprocess.check_output([str(bin_dir/'ffprobe.exe'),'-v','error','-show_entries','format=duration:stream=codec_type,width,height','-of','json',str(p)],timeout=30,creationflags=subprocess.CREATE_NO_WINDOW))
    if not any(r.get('codec_type')=='video' for r in data['streams']):raise ValueError('没有可编辑的视频轨道。')
    duration=float(data['format']['duration'])
    if not math.isfinite(duration) or duration<=0:raise ValueError('未取得有效时长。')
    return duration,any(r.get('codec_type')=='audio' for r in data['streams'])
def clean_shots(shots,duration):
    if not isinstance(shots,list) or not 1<=len(shots)<=80:raise ValueError('请保留 1 到 80 个镜头。')
    valid=[]
    for i,s in enumerate(shots,1):
        a,b=float(s['a']),float(s['b'])
        if not 0<=a<b<=duration+.01 or round(b*1000)-round(a*1000)<50:raise ValueError(f'镜头 {i} 的起止时间无效。')
        valid.append(dict(a=round(a,3),b=round(b,3),label=str(s.get('label',''))[:100],group=str(s.get('group',''))[:48],note=str(s.get('note',''))[:500],mute=bool(s.get('mute'))))
    return valid
def project(c,k,uid):
    r=c.execute('SELECT * FROM projects WHERE id=? AND owner=?',(k,uid)).fetchone()
    if not r:raise ValueError('制作项目不存在。')
    item=dict(r);item["creative"]=get(c,"creative.project."+str(k),{});item['shots']=json.loads(item['shots'])
    item['renders']=query(c,'SELECT id,revision,opened,state,path,error FROM renders WHERE project=? ORDER BY id DESC',(k,))
    return item
def studio(op,p,u,space):
    if u['role'] not in ('owner','staff') or u['id']!=space.MEMBER_ID:raise PermissionError
    uid=u['id']
    k=int(p.get('id') or 0)
    with connection(op not in ['projects','project']) as c:
        if op=='projects':return query(c,'SELECT id,title,modified,revision,review,duration FROM projects WHERE owner=? ORDER BY modified DESC LIMIT 200',(uid,))
        if op=='create':
            path=path_of(p['path'],space);duration,_=probe(path);duration=round(duration,3)
            size=max(8,math.ceil(duration/60))
            cuts=[dict(a=i,b=min(i+size,duration),group='主片',label='镜头 '+str(i//size+1),mute=False,note='') for i in range(0,math.ceil(duration),size)]
            if len(cuts)>1 and round(cuts[-1]['b']*1000)-round(cuts[-1]['a']*1000)<50:
                cuts.pop();cuts[-1]['b']=duration
            k=c.execute('INSERT INTO projects(owner,title,path,caption,translations,duration,shots,revision,modified,review) VALUES(?,?,?,?,?,?,?,1,?,?)',
              (uid,str(p.get('title') or path.stem)[:120],str(path),str(p.get('caption',''))[:2000],str(p.get('translation',''))[:2000],duration,pack(cuts),stamp(),'草稿')).lastrowid
        elif op!='project':
            old=project(c,k,uid)
            if p.get('revision')!=old['revision']:raise ValueError('此项目已被更新，请重新打开。')
            if op=='save':
                changes=(str(p.get('title','')).strip()[:120],str(p.get('caption',''))[:2000],str(p.get('translations',''))[:2000],
                    pack(clean_shots(p['shots'],old['duration'])))
                if not changes[0]:raise ValueError('请填写项目标题。')
                tpl=creative.template(p.get('creative') or {})
                if tpl!=old['creative'] or changes!=(old['title'],old['caption'],old['translations'],pack(old['shots'])):
                    setval(c,"creative.project."+str(k),tpl)
                    c.execute("UPDATE projects SET title=?,caption=?,translations=?,shots=?,revision=revision+1,modified=?,review='草稿' WHERE id=?",(*changes,stamp(),k))
            elif op=='render':
                if any(r['state']=='running' for r in old['renders']):raise ValueError('此项目正在合成，请稍候。')
                spec={n:old[n] for n in ('title','caption','translations','shots','revision','creative')}
                rid=c.execute("INSERT INTO renders(project,revision,opened,state,spec) VALUES(?,?,?,'running',?)",(k,old['revision'],stamp(),pack(spec))).lastrowid
                c.execute("UPDATE projects SET review='合成中',modified=? WHERE id=?",(stamp(),k));c.commit()
                workers.submit(render,k,rid,old,space)
            elif op=='review':
                chosen=next((x for x in old['renders'] if x['revision']==old['revision'] and x['state']=='done'),None)
                if not chosen:raise ValueError('请先完成当前版本合成。')
                path_of(chosen['path'],space)
                if old['review']!='待审片':raise ValueError('该版本已审片或尚未完成，请刷新。')
                creative.event(c,uid,'审核通过' if p.get('approve') else '退回修改',k)
                c.execute('UPDATE projects SET review=?,modified=? WHERE id=?',('已通过' if p.get('approve') else '需修改',stamp(),k))
            else:raise ValueError('没有这个操作。')
        return project(c,k,uid)
def render(k,rid,old,space):
    state='failed';message='合成失败，请检查素材和磁盘空间。';target=None
    try:
        raw=path_of(old['path'],space);duration,audio=probe(raw)
        shots=clean_shots(old['shots'],duration)
        steps=[];groups=[]
        for i,s in enumerate(shots):
            trim=f"start={s['a']}:end={s['b']}"
            steps.append(f"[0:v]trim={trim},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1[v{i}]")
            groups.append(f'[v{i}]')
            if audio:
                steps.append(f"[0:a]atrim={trim},asetpts=PTS-STARTPTS,volume={0 if s['mute'] else 1}[a{i}]")
                groups.append(f'[a{i}]')
        steps.append(''.join(groups)+f'concat=n={len(shots)}:v=1:a={int(audio)}[v]'+('[a]' if audio else ''))
        out=space.ROOT/'out'/'Studio';out.mkdir(parents=True,exist_ok=True)
        file=out/f'Ark-{k}-v{old["revision"]}-{rid}-{secrets.token_hex(3)}.mp4'
        tmp=file.with_suffix('.part.mp4')
        with tempfile.TemporaryDirectory(dir=out,ignore_cleanup_errors=True) as scratch:
            params=[]
            duration=sum(s['b']-s['a'] for s in shots)
            overlay=creative.filters(old['creative'],Path(scratch),duration)
            if old['creative'].get('voice'):
                with connection() as c:
                    voice=creative.asset_path(c,old['creative']['voice'],space)
                if not probe(voice)[1]:raise ValueError()
                params=['-i',str(voice)]
                if audio:
                    steps[-1]=steps[-1].replace('[a]','[original]')
                    steps.append('[original]volume=0.22[low];[low][1:a]amix=inputs=2:duration=first:normalize=0[a]')
                else:
                    steps.append(f'[1:a]apad,atrim=duration={duration}[a]')
                audio=True
            if overlay:
                steps=[step.replace('[v]','[clean]') for step in steps]
                steps.append('[clean]'+overlay+'[v]')
            cmd=[str(bin_dir/'ffmpeg.exe'),'-hide_banner','-v','error','-nostdin','-i',str(raw),*params,'-filter_complex',';'.join(steps),'-map','[v]']
            if audio:cmd+=['-map','[a]','-c:a','aac','-b:a','160k']
            cmd+=['-c:v','libx264','-crf','19','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(tmp)]
            subprocess.run(cmd,cwd=scratch,check=True,timeout=5400,creationflags=subprocess.CREATE_NO_WINDOW,stderr=subprocess.DEVNULL)
        actual,has_audio=probe(tmp)
        if audio and not has_audio:
            message='输出缺少预期音轨，请检查素材并重试。'
            raise ValueError(message)
        if abs(actual-sum(s['b']-s['a'] for s in shots))>max(.6,len(shots)*.095):raise ValueError()
        tmp.replace(file);target=str(file);state='done';message=''
    except Exception:
        if 'tmp' in locals():tmp.unlink(missing_ok=True)
    with connection(True) as c:
        if state=='done':creative.event(c,space.MEMBER_ID,'完成视频',k)
        c.execute('UPDATE renders SET state=?,path=?,error=? WHERE id=?',(state,target,message,rid))
        c.execute('UPDATE projects SET review=?,modified=? WHERE id=? AND revision=?',('待审片' if state=='done' else '合成失败',stamp(),k,old['revision']))

