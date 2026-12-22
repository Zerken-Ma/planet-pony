"""Private three-lane motion workspace. Local media processing, no network client."""
import base64, hashlib, json, re, secrets, shutil, subprocess, tempfile, threading, time
from fractions import Fraction
from pathlib import Path
import appdb as db
import creative as cr

_BIN=db.ROOT.parent/'TD'/'runtime'/'ffmpeg'
_LIMIT=4*1024**3
_CHUNK=512*1024
_LOCAL=threading.BoundedSemaphore(2)
_FORMATS={'.mp4':'mov','.mov':'mov','.m4v':'mov','.mkv':'matroska','.webm':'matroska','.avi':'avi'}
_IMAGES={'.jpg':'jpeg_pipe','.jpeg':'jpeg_pipe','.png':'png_pipe','.webp':'webp_pipe'}

def require(ok,message):
    if not ok:raise ValueError(message)

def schema(c):
    cr.board_schema(c)
    c.execute('''create table if not exists motion_lanes(uid integer,board text,lane integer,doc text,
                 primary key(uid,board,lane))''')
    c.execute('''create table if not exists motion_tasks(uid integer,task text,board text,doc text,
                 primary key(uid,task))''')
    c.execute('create index if not exists motion_board on motion_tasks(uid,board)')

def folder(space,*parts):
    root=Path(space.ROOT).resolve(strict=True)
    path=root
    for part in parts:
        require(part not in ('.','..') and re.fullmatch(r'[a-zA-Z0-9_-]+',part),'素材目录无效。')
        path=path/part
        path.mkdir(exist_ok=True)
        require(path.resolve(strict=True)==path,'请使用成员本机目录，不能通过链接写入。')
    return path

def vault(space):
    return folder(space,'web','data','motion')

def media_dir(space,task):
    return folder(space,'out','Motion',task)

def checked(path,limit=_LIMIT):
    path=Path(path)
    require(path.is_absolute() and not str(path).replace('/','\\').startswith('\\\\') and
            path.resolve(strict=True)==path and path.is_file(),'素材不可用，请重新选择。')
    require(0<path.stat().st_size<=limit,'文件为空或超过大小限制。')
    return path

def digest(path):
    with checked(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def execution(tool,args,timeout=60):
    try:
        return subprocess.run([str(_BIN/(tool+'.exe')),'-v','error',*map(str,args)],
            stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            timeout=timeout,check=True,creationflags=subprocess.CREATE_NO_WINDOW).stdout
    except subprocess.TimeoutExpired:raise ValueError('本机处理超时，请缩短视频或降低分辨率。') from None
    except (OSError,subprocess.CalledProcessError):raise ValueError('无法解码或保存素材，请检查格式、时长与磁盘空间。') from None

def input_args(path,kind=None):
    fmt=kind or _FORMATS.get(path.suffix.lower())
    require(fmt,'不支持该视频格式。')
    return ['-protocol_whitelist','file','-f',fmt,'-i',checked(path)]

def encode(args):
    execution('ffmpeg',['-nostdin','-xerror','-n','-filter_threads','2',*args],300)

def inspect_media(path,fmt=None):
    raw=execution('ffprobe',['-show_entries','format=duration:stream=codec_name,codec_type,width,height,duration,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic:stream_side_data=rotation','-of','json',*input_args(path,fmt)])
    data=json.loads(raw)
    streams=data.get('streams',[])
    video=next((s for s in streams if s.get('codec_type')=='video' and not s.get('disposition',{}).get('attached_pic')),None)
    require(video,'未检测到可用画面。')
    width,height=video.get('width',0),video.get('height',0)
    require(0<width<=16384 and 0<height<=16384 and width*height<=50000000,'请使用有效尺寸的素材，最多 5000 万像素。')
    rotation=next((int(s['rotation']) for s in video.get('side_data_list',[]) if 'rotation' in s),0)%360
    require(rotation in (0,90,180,270),'画面旋转角度无效。')
    if rotation in (90,270):width,height=height,width
    info=dict(width=width,height=height,bytes=path.stat().st_size,rotation=rotation,
              orientation='竖屏' if height>width else '横屏' if width>height else '方形')
    if fmt:return info
    audio=next((s for s in streams if s.get('codec_type')=='audio'),None)
    try:
        fps=float(Fraction(video.get('avg_frame_rate') or '0'))
    except (ValueError,ZeroDivisionError):fps=0
    try:
        if not fps:fps=float(Fraction(video.get('r_frame_rate','0')))
        duration=float(video.get('duration') or data['format']['duration'])
        audio_length=float(audio.get('duration') or duration) if audio else None
    except (KeyError,TypeError,OverflowError,ValueError,ZeroDivisionError):
        raise ValueError('无法核实画面时长和帧率。') from None
    require(0<fps<=240 and .05<=duration<=86400 and (audio_length is None or 0<audio_length<=86400),'视频时长、音轨或帧率异常。')
    info.update(fps=round(fps,3),duration=round(duration,3),audio=bool(audio),audioDuration=round(audio_length,3) if audio else None)
    return info

def preview(path,fmt,dest,maximum):
    encode([*input_args(path,fmt),'-map','0:v:0','-frames:v','1','-vf',
        f'scale=min({maximum}\\,iw):min({maximum}\\,ih):force_original_aspect_ratio=decrease',
        '-map_metadata','-1','-q:v','3','-update','1',dest])

def image(space,p):
    name=cr.text(p.get('name'),130)
    ext=Path(name).suffix.lower()
    require(name and not re.search(r'[/\\:]',name) and ext in _IMAGES,'请选择 JPG、PNG 或 WebP 原图。')
    index=p.get('index')
    require(type(index)==int and 0<=index<64 and type(p.get('done'))==bool,'图片分块无效。')
    token=p.get('token')
    if index==0:
        require(not token,'请重新选择原图。')
        token=secrets.token_hex(16)
    require(isinstance(token,str) and re.fullmatch('[0-9a-f]{32}',token),'请重新选择原图。')
    require(isinstance(p.get('data'),str) and (index!=63 or p['done']),'图片格式或大小有误。')
    data=base64.b64decode(p['data'],validate=True)
    require(0<len(data)<=_CHUNK and (p['done'] or len(data)==_CHUNK),'原图每块最多 512 KiB，总计最多 32 MiB。')
    root=vault(space);tmp=root/(token+'.part')
    if index:checked(tmp,32*1024**2)
    else:
        for abandoned in root.glob('*.part'):
            try:
                if re.fullmatch('[0-9a-f]{32}',abandoned.stem) and abandoned.stat().st_mtime<time.time()-86400:
                    abandoned.unlink()
            except OSError:pass
    with tmp.open('xb' if not index else 'r+b') as f:
        require(f.seek(0,2)==index*_CHUNK,'图片传输顺序有误，请重新选择。')
        f.write(data)
    if not p['done']:return dict(token=token)
    ident=secrets.token_hex(12)
    original=root/(ident+ext);thumb=root/(ident+'.preview.jpg')
    try:
        info=inspect_media(tmp,_IMAGES[ext])
        preview(tmp,_IMAGES[ext],thumb,780)
        jpeg=checked(thumb,685000).read_bytes()
        with db.connection(True) as c:
            schema(c)
            tmp.rename(original)
            c.execute('insert into creative_refs values(?,?,?,?,?,?)',(space.MEMBER_ID,ident,'image',name,str(original),jpeg))
        return dict(id=ident,name=name,kind='image',original=True,**info)
    except Exception:
        original.unlink(missing_ok=True)
        raise
    finally:
        thumb.unlink(missing_ok=True);tmp.unlink(missing_ok=True)

def board_doc(c,uid,ident):
    row=c.execute('select doc from creative_boards where uid=? and id=?',(uid,ident)).fetchone()
    return json.loads(row[0]) if row else None

def lane_doc(c,uid,ident,lane):
    row=c.execute('select doc from motion_lanes where uid=? and board=? and lane=?',(uid,ident,lane)).fetchone()
    return json.loads(row[0]) if row else None

def context(c,uid,p,require_shot=True):
    board=board_doc(c,uid,p.get('id'))
    require(board and board['revision']==p.get('revision'),'画布已变化，请重新打开并确认分镜。')
    require(board['consent'],'请在保存画布时确认素材授权。')
    require(type(p.get('lane'))==int and 1<=p['lane']<=3,'请选择第 1 至 3 组。')
    if require_shot:require(any(n['id']==p.get('shot') and n['kind']=='shot' for n in board['nodes']),'请重新选择分镜。')
    lane=lane_doc(c,uid,p['id'],p['lane'])
    require((lane['version'] if lane else 0)==p.get('version',0),'本组配置已更新，请重新打开。')
    return board,lane

def active(task,board,lane):
    return bool(board and lane and board['consent'] and not task.get('attached') and
        board['revision']==task['revision']==lane['revision'] and task['shot']==lane['shot'] and task['version']==lane['version'] and
        any(n['kind']=='shot' and n['id']==task['shot'] for n in board['nodes']))

def lookup(c,uid,task):
    row=c.execute('select doc from motion_tasks where uid=? and task=?',(uid,task)).fetchone()
    require(row,'当前成员无此任务。')
    t=json.loads(row[0])
    return dict(t,current=active(t,board_doc(c,uid,t['id']),lane_doc(c,uid,t['id'],t['lane'])))

def store(c,uid,t):
    doc={k:v for k,v in t.items() if k!='current'}
    c.execute('insert or replace into motion_tasks values(?,?,?,?)',(uid,t['task'],t['id'],db.pack(doc)))

def intact(path,info):
    try:
        return path.resolve(strict=True)==path and path.is_file() and path.stat().st_size==info['bytes']
    except OSError:return False

def list_items(space,ident):
    uid=space.MEMBER_ID
    with db.connection() as c:
        board=board_doc(c,uid,ident)
        lanes=[json.loads(q[0]) for q in c.execute('select doc from motion_lanes where uid=? and board=? order by lane',(uid,ident))]
        current={l['lane']:l for l in lanes}
        tasks=[]
        for row in c.execute('select doc from motion_tasks where uid=? and board=? order by rowid desc',(uid,ident)):
            t=json.loads(row[0]);t['current']=active(t,board,current.get(t['lane']))
            directory=space.ROOT/'out'/'Motion'/t['task']
            missing=[side for side in ('clip','result') if t.get(side) and not intact(directory/(side+'.mp4'),t[side])]
            if missing:
                t.update(status='missing',current=False,warning='本机文件已移动或损坏，请恢复原文件。',result=None)
            tasks.append(t)
        return dict(lanes=lanes,tasks=tasks)

def reference_path(space,r,kind):
    if kind=='video':
        import editor
        require(r['kind']=='video','动作素材需要视频。')
        path=editor.path_of(r['local'],space)
    else:
        require(r['kind']=='image' and r['local'],'参考图仅有预览，请重新选择授权原图。')
        path=Path(r['local'])
        require(path.parent==space.ROOT/'web'/'data'/'motion' and path.stem==r['id'] and path.suffix in _IMAGES,
                '请重新选择参考原图。')
    return checked(path)

def reference_label(r):
    return dict(id=r['id'],kind=r['kind'],name=r['name'],original=True)

def library(space,p):
    """Only index files this member has already imported. Never walk the disk or expose paths."""
    kind=p.get('kind')
    offset=p.get('offset',0)
    require(kind in ('image','video') and type(offset) is int and offset>=0,'请选择素材类型和页码。')
    items=[];seen=set()
    with db.connection() as c:
        rows=c.execute("""SELECT id,kind,name,local FROM creative_refs
            WHERE uid=? AND kind=? AND local<>'' ORDER BY rowid DESC""",(space.MEMBER_ID,kind))
        for r in rows:
            if r['local'] in seen:continue
            seen.add(r['local'])
            try:reference_path(space,r,kind)
            except (ValueError,OSError,RuntimeError):continue
            if offset:
                offset-=1
                continue
            items.append(reference_label(r))
            if len(items)>12:break
    return dict(items=items[:12],more=len(items)>12)

def selected_ref(space,p):
    with db.connection() as c:
        ref=cr.board_ref(c,space.MEMBER_ID,p.get('id'))
    try:path=reference_path(space,ref,ref['kind'])
    except (OSError,RuntimeError):raise ValueError('素材文件已移动，请重新导入。') from None
    return dict(reference_label(ref),**inspect_media(path,_IMAGES.get(path.suffix)))

def references(space,c,p):
    refs={}
    require(not p.get('scene') or p['scene']!=p.get('person'),'人物与场景请使用不同的参考图。')
    for field in ('video','person','scene'):
        if field=='scene' and not p.get(field):continue
        r=cr.board_ref(c,space.MEMBER_ID,p.get(field))
        path=reference_path(space,r,'video' if field=='video' else 'image')
        refs[field]=(reference_label(r),path)
    return refs

def save(space,p):
    uid=space.MEMBER_ID
    with db.connection() as c:
        context(c,uid,p)
        inputs=references(space,c,p)
    refs={}
    for field,(meta,path) in inputs.items():
        fmt=None if field=='video' else _IMAGES[path.suffix]
        refs[field]=dict(meta,**inspect_media(path,fmt),sha256=digest(path))
    video=refs['video']
    require(all(type(p.get(k,0)) in (float,int) for k in ('start','end')),'请选择有效起止时间。')
    start=cr.board_number(p.get('start',0),0,video['duration'])
    end=cr.board_number(p.get('end',video['duration']),0,video['duration']+.01)
    require(.5<=end-start<=60,'请选择 0.5 至 60 秒的动作片段。')
    resolution=p.get('resolution','auto');audio=p.get('audio','mute')
    require(resolution in ('auto','480p','720p','1080p') and audio in ('original','mute','model'),'请选择有效分辨率和声音设置。')
    require(audio!='original' or video['audio'],'动作素材没有音轨，请选择静音或成片音轨。')
    doc=dict(id=p['id'],revision=p['revision'],lane=p['lane'],shot=p['shot'],video=p['video'],person=p['person'],
             scene=p.get('scene') or '',start=start,end=end,resolution=resolution,audio=audio,prompt=cr.text(p.get('prompt'),1600),
             refs=refs,consent=True)
    with db.connection(True) as c:
        _,old=context(c,uid,p)
        if old and all(old.get(k)==v for k,v in doc.items()):return old
        doc.update(version=(old['version'] if old else 0)+1,changed=db.stamp())
        c.execute('insert or replace into motion_lanes values(?,?,?,?)',(uid,p['id'],p['lane'],db.pack(doc)))
    return doc

def verify_output(path,expected=None):
    info=inspect_media(path)
    require(info['bytes']<=512*1024**2 and .1<=info['duration']<=180,'输出视频需在 180 秒、512 MiB 内。')
    if expected is not None:require(abs(info['duration']-expected)<=.2,'实际片段长度与选择范围不一致。')
    if info['audio']:require(abs(info['duration']-info['audioDuration'])<=.25,'音画长度不符，请检查素材。')
    require(info['rotation']==0 and info['width']%2==info['height']%2==0,'画面方向或尺寸未正确转换。')
    info['sha256']=digest(path)
    return info

def video_options(size):
    return ['-map_metadata','-1','-map_chapters','-1','-vf',size+',setsar=1,fps=30,format=yuv420p',
            '-c:v','libx264','-preset','veryfast','-threads','3','-crf','19','-movflags','+faststart']

def discard_preparation(dest):
    for name in ('clip.mp4','upload.mp4','scene.jpg','person.jpg'):
        (dest/name).unlink(missing_ok=True)
    try:dest.rmdir()
    except OSError:pass

def prepare(space,p):
    uid=space.MEMBER_ID
    with db.connection() as c:
        board,lane=context(c,uid,p)
        require(lane and active(lane,board,lane) and lane['shot']==p.get('shot'),'请先保存当前分镜和分组。')
        raw=references(space,c,lane)
    task=secrets.token_hex(12)
    dest=media_dir(space,task);clip=dest/'clip.mp4'
    try:
        for k,(_,path) in raw.items():
            require(digest(path)==lane['refs'][k]['sha256'],'素材文件已变化，请重新保存本组。')
            if k!='video':preview(path,_IMAGES[path.suffix],dest/(k+'.jpg'),4096)
        video=lane['refs']['video']
        w,h=video['width'],video['height']
        limit=1080 if lane['resolution']=='auto' else int(lane['resolution'][:-1])
        ratio=min(limit/min(w,h),1920/max(w,h))
        if lane['resolution']=='auto':ratio=min(ratio,1)
        width,height=(max(2,2*round(v*ratio/2)) for v in (w,h))
        seconds=round(lane['end']-lane['start'],3)
        orig=lane['audio']=='original'
        sound=['-map','0:a:0','-af','aresample=48000:async=1:first_pts=0,apad','-c:a','aac'] if orig else ['-an']
        encode(['-ss',lane['start'],*input_args(raw['video'][1]),'-t',seconds,'-map','0:V:0',*sound,
                *video_options(f'scale={width}:{height}'),clip])
        info=verify_output(clip,seconds)
        require(info['audio']==orig,'无法保留原始音轨，请核实片段。')
        if orig:
            encode([*input_args(clip),'-map','0:v:0','-c:v','copy','-map_metadata','-1','-an',dest/'upload.mp4'])
            upload=verify_output(dest/'upload.mp4',seconds)
            require(not upload['audio'],'动作视频未能移除声音。')
        else:upload=info
        hashes={k:digest(dest/(k+'.jpg')) for k in raw if k!='video'}
        hashes['video']=upload['sha256']
        fingerprint=hashlib.sha256(db.pack([uid,lane,hashes]).encode()).hexdigest()
        doc=dict(lane,task=task,originRevision=lane['revision'],clip=info,result=None,changed=db.stamp(),
                 status='prepared',fingerprint=fingerprint,assets=hashes,warning='')
        with db.connection(True) as c:
            board,now=context(c,uid,p)
            require(active(doc,board,now),'素材准备期间分镜发生变化，请重新准备。')
            for row in c.execute('select doc from motion_tasks where uid=? and board=? order by rowid desc',(uid,p['id'])):
                prior=json.loads(row[0])
                if prior['fingerprint']==fingerprint and not prior['result'] and active(prior,board,now):
                    before=media_dir(space,prior['task'])
                    if intact(before/'clip.mp4',prior['clip']) and digest(before/'clip.mp4')==prior['clip']['sha256'] and all(
                            (before/(k+'.jpg')).is_file() and digest(before/(k+'.jpg'))==sha for k,sha in prior['assets'].items() if k!='video') and (
                            not orig or (before/'upload.mp4').is_file() and digest(before/'upload.mp4')==prior['assets']['video']):
                        discard_preparation(dest)
                        return dict(prior,current=True)
            store(c,uid,doc)
        return dict(doc,current=True)
    except Exception:
        discard_preparation(dest)
        raise

def file_for(space,t,which):
    require(which in ('clip','result') and t.get(which),'该视频尚未准备完成。')
    path=media_dir(space,t['task'])/(which+'.mp4')
    require(digest(path)==t[which]['sha256'],'视频内容发生变化，请重新核实。')
    return path

def sources(space,task):
    """Only verified, member-owned, current assets. No sound or local file names in the upload set."""
    with db.connection() as c:t=lookup(c,space.MEMBER_ID,task)
    require(t['current'] and not t['result'],'任务已有成片或分镜已变动，请重新准备。')
    files=dict(scene=None)
    dest=media_dir(space,task)
    for field,sha in t['assets'].items():
        name=('upload.mp4' if t['audio']=='original' else 'clip.mp4') if field=='video' else field+'.jpg'
        path=dest/name
        require(digest(path)==sha,'准备素材已变化，已停止提交。')
        files[field]=path
    return dict({k:t[k] for k in ('task','id','revision','shot','lane','version','resolution','prompt','audio','fingerprint')},
                clip=dict(t['clip'],audio=False,audioDuration=None,bytes=files['video'].stat().st_size,sha256=t['assets']['video']),**files)

def _accept(space,task,path,source):
    uid=space.MEMBER_ID
    with db.connection() as c:t=lookup(c,uid,task)
    require(not t['result'],'本任务已有成片，请另行准备一份。')
    path=checked(path,512*1024**2)
    info=inspect_media(path)
    require(.1<=info['duration']<=180 and max(info['width'],info['height'])<=8192,'请选择时长不超过 180 秒、最长边不超过 8192 像素的成片。')
    clip=file_for(space,t,'clip')
    require(path!=clip,'请单独选择成片。')
    dest=media_dir(space,task)
    original=t['audio']=='original'
    has_audio=original or (t['audio']=='model' and info['audio'])
    length=info['duration']
    sound=['-map','1:a:0' if original else '0:a:0','-af','aresample=48000:async=1:first_pts=0,apad','-c:a','aac'] if has_audio else ['-an']
    warnings=[]
    if abs(length-t['clip']['duration'])>.25:
        warnings.append(f'成片实际 {length:g} 秒，与参考片段 {t["clip"]["duration"]:g} 秒不同。')
        if original:warnings.append('原声已按成片长度裁剪或在末尾补静音。')
    if t['audio']=='model' and not has_audio:warnings.append('成片没有音轨，已保留静音。')
    if has_audio and not original and abs(info['audioDuration']-length)>.25:warnings.append('成片音轨已按画面长度裁剪或补静音。')
    with tempfile.TemporaryDirectory(dir=dest,ignore_cleanup_errors=True) as tmp:
        out=Path(tmp)/'result.mp4'
        encode([*input_args(path),*(input_args(clip) if original else []),'-map','0:V:0','-t',length,*sound,
                *video_options('scale=trunc(iw/2)*2:trunc(ih/2)*2'),out])
        result=verify_output(out,length)
        require(result['audio']==has_audio,'成片音轨与所选设置不一致。')
        if result['orientation']!=t['clip']['orientation']:warnings.append('成片方向与动作片段不同，请对比确认。')
        # Keep the exact downloaded response private. Only the validated
        # edit-ready copy is offered to the canvas and the playback endpoint.
        original_path=vault(space)/(task+'-original.mp4')
        candidate=Path(tmp)/'original.mp4'
        if source=='cloud':
            require(path.suffix.lower()=='.mp4','服务返回的成片格式无效。')
            shutil.copyfile(path,candidate)
            require(digest(candidate)==digest(path),'取回文件已变化。')
        final=dest/'result.mp4'
        installed=[]
        try:
            with db.connection(True) as c:
                now=lookup(c,uid,task)
                require(not now['result'],'本任务已有成片。')
                if source=='cloud':
                    candidate.rename(original_path)
                    installed.append(original_path)
                out.rename(final)
                installed.append(final)
                ref=secrets.token_hex(12)
                name='动作迁移-'+str(now['lane'])+'-'+task[:8]+'.mp4'
                c.execute("insert into creative_refs values(?,?,'video',?,?,null)",(uid,ref,name,str(final)))
                now.update(result=dict(result,id=ref,name=name),source=source,status='ready',changed=db.stamp(),warning=''.join(warnings))
                store(c,uid,now)
        except Exception:
            for dest_file in installed:dest_file.unlink(missing_ok=True)
            raise
    return now

def accept(space,task,path,source='cloud'):
    """Trusted cloud downloader passes a temporary MP4. Never accepts a URL or arbitrary user path."""
    require(source=='cloud','无效的产出来源。')
    local=checked(path,512*1024**2)
    require(local.is_relative_to((space.ROOT/'out').resolve()),'请使用当前成员已下载的成片。')
    with _LOCAL:return _accept(space,task,Path(path),source)

def attach(space,p):
    uid=space.MEMBER_ID
    with db.connection() as c:
        t=lookup(c,uid,p.get('task'))
        require(t['current'],'该候选属于旧版本，请转入独立剪辑。')
    file_for(space,t,'result')
    with db.connection(True) as c:
        t=lookup(c,uid,p['task'])
        require(t['current'],'当前分镜已更新，请重新准备。')
        board=board_doc(c,uid,t['id'])
        node=next(n for n in board['nodes'] if n['id']==t['shot'])
        result=t['result']
        cr.board_ref(c,uid,result['id'])
        node.update(output=result['id'],outputKind='video',outputName=result['name'])
        board['revision']+=1;board['changed']=db.stamp()
        c.execute('update creative_boards set doc=?,revision=?,changed=? where uid=? and id=?',
                (db.pack(board),board['revision'],board['changed'],uid,t['id']))
        # Only this operation can carry unaffected shots across a revision.
        # Any normal canvas save invalidates every old binding.
        for row in c.execute('select doc from motion_lanes where uid=? and board=?',(uid,t['id'])).fetchall():
            lane=json.loads(row[0])
            if lane['revision']!=t['revision'] or lane['shot']==t['shot']:continue
            lane['revision']=board['revision']
            c.execute('update motion_lanes set doc=? where uid=? and board=? and lane=?',
                      (db.pack(lane),uid,t['id'],lane['lane']))
            for r in c.execute('select doc from motion_tasks where uid=? and board=?',(uid,t['id'])).fetchall():
                other=json.loads(r[0])
                if other['revision']==t['revision'] and other['lane']==lane['lane'] and other['version']==lane['version']:
                    other['revision']=board['revision'];store(c,uid,other)
        t['attached']=True;store(c,uid,t)
        cr.event(c,uid,'动作成片转入分镜',t['shot'])
        return board

def dispatch(u,p,space):
    if u.get('role') not in ('owner','staff') or space.MEMBER_ID!=u['id']:raise PermissionError
    op=p['action']
    with db.connection(True) as c:schema(c)
    if op=='motionCloud':
        import motion_cloud
        return motion_cloud.dispatch(u,p,space)
    if op=='motionLibrary':return library(space,p)
    if op=='motionRef':
        with _LOCAL:return selected_ref(space,p)
    if op=='motionList':return list_items(space,p.get('id'))
    if op=='motionMedia':
        with db.connection() as c:t=lookup(c,u['id'],p.get('task'))
        path=file_for(space,t,p.get('which'))
        return space.ark_api.media(str(path),space._FILE_ROOTS,space.VIDEO_EXT)
    require(p.get('consent') is True,'请先确认人物、动作、场景及声音的使用授权。')
    if op=='motionFilm':
        with db.connection() as c:t=lookup(c,u['id'],p.get('task'))
        return dict(path=str(file_for(space,t,'result')))
    if op=='motionAttach':return attach(space,p)
    with _LOCAL:
        if op=='motionImage':return image(space,p)
        if op=='motionSave':return save(space,p)
        if op=='motionPrepare':return prepare(space,p)
        if op=='motionImport':
            import editor
            return _accept(space,p.get('task'),editor.path_of(p.get('path'),space),'manual')
    raise ValueError('没有这个动作迁移操作。')
