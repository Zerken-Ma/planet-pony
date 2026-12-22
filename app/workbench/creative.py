"""Private media and editable creative projects. Only opted-in metadata is replicated."""
import hashlib, json, re, secrets, shutil, textwrap
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
import appdb as db

def event(c,uid,kind,detail):
    import systemdesk
    systemdesk.event(c,uid,kind,str(detail))

def text(v,n=200):
    t=str(v or '').strip()[:n]
    if re.search(r'(?i)sk-[\w-]{12}|Bearer\s+|api[_ -]?key\s*[:=]|access_token|[\0-\x08\x0e-\x1f]',t):
        raise ValueError('请移除凭据或异常字符。')
    return t

def link(value):
    if not value:return ''
    p=urlsplit(text(value,900))
    allowed=('douyin.com','iesdouyin.com','tiktok.com','instagram.com','youtube.com','youtu.be','x.com','kuaishou.com','twitter.com','xiaohongshu.com','xhslink.com','xhslink.cn','bilibili.com','b23.tv','weibo.com','weibo.cn','channels.weixin.qq.com','weixin.qq.com')
    host=p.hostname or ''
    if (p.scheme!='https' or p.username or p.password or p.port or '\\' in value or
            not any(host==m or host.endswith('.'+m) for m in allowed)):
        raise ValueError('请使用平台的公开 HTTPS 作品链接。')
    from web.platform_media import route
    matched=route(value)
    if matched:return matched[1]
    query=''
    if host.endswith('youtube.com'):
        match=re.search(r'(?:^|&)v=([a-zA-Z0-9_-]+)',p.query)
        if match:query='v='+match[1]
    return urlunsplit(('https',host,p.path.rstrip('/'),query,''))

def template(raw):
    if not raw:return {}
    t={k:text(raw.get(k),n) for k,n in [('name',48),('intro',80),('end',80),('comment',120),('sub',1800),('ratio',10),('voice',48)]}
    if t['ratio'] not in ('','原比例','9:16','1:1','16:9'):raise ValueError('请重新选择画面比例。')
    list(subtitles(t['sub']))
    return t

def subtitles(raw):
    for s in raw.splitlines():
        if not s.strip():continue
        m=re.fullmatch(r'\s*(\d+\.?\d*)\s*-\s*(\d+\.?\d*)\s+(.{1,160})',s)
        if not m or not 0<=float(m[1])<float(m[2])<=86400:raise ValueError('字幕格式为「开始秒-结束秒 文字」，每行一条。')
        yield float(m[1]),float(m[2]),m[3]

def filters(t,folder,length):
    if not t:return ''
    t=template(t)
    out=[]
    size={'9:16':(720,1280),'16:9':(1280,720),'1:1':(1080,1080)}.get(t['ratio'])
    if size:
        w,h=size
        out.append(f'scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1')
    def label(content,place,begin,stop,bg):
        if not content or begin>=stop:return
        f=folder/f'overlay{len(out)}.txt'
        f.write_text(textwrap.fill(content,18),encoding='utf8')
        out.append(f"drawtext=font='Microsoft YaHei':textfile={f.name}:expansion=none:fontcolor=white:fontsize=w/25:box=1:boxcolor={bg}@0.82:boxborderw=9:x=(w-text_w)/2:y={place}:enable='between(t,{begin},{stop})'")
    label(t['intro'],'h*0.1',0,min(length/2,3),'0x092b3d')
    label(t['end'],'h*0.1',max(length/2,length-3),length,'0x092b3d')
    label(t['comment'],'h*0.35',0,length,'0x006861')
    for a,b,s in subtitles(t['sub']):label(s,'h*0.87-text_h',a,min(b,length),'black')
    return ','.join(out)

def schema(c):
    c.execute('''CREATE TABLE IF NOT EXISTS creative_assets(
        id text primary key, uid integer, changed text, shared integer, meta text, path text,
        digest text, fingerprint text, uses integer default 0, latest text default '')''')
    c.execute('CREATE INDEX IF NOT EXISTS creative_user ON creative_assets(uid,changed)')

def exposed(r):
    return dict(json.loads(r['meta']),id=r['id'],changed=r['changed'],hash=r['digest'],
                fingerprint=r['fingerprint'],uses=r['uses'],latest=r['latest'],shared=bool(r['shared']))

def share(c):
    if not c.execute("select 1 from sqlite_master where type='table' and name='creative_assets'").fetchone():return []
    return [exposed(r) for r in c.execute('select * from creative_assets where shared=1 order by changed desc')]

def receive(c,rows):
    # Never carry over a local file reference or the author's licensing decision.
    if not isinstance(rows,list):raise ValueError('素材清单无法读取。')
    values=[]
    for r in rows:
        if not isinstance(r,dict) or not re.fullmatch('[a-f0-9]{24}',str(r.get('id'))):raise ValueError('素材编号无效。')
        values.append(dict(meta(r),id='team-'+r['id'],changed=text(r['changed'],32),hash=text(r.get('hash'),64),
                           fingerprint=text(r.get('fingerprint'),80),uses=int(r.get('uses',0)),latest=text(r.get('latest'),32),shared=True))
    db.setval(c,'creative.team',values)

def count(raw):
    if raw is None or raw=='':return None
    n=int(raw)
    if not 0<=n<=9007199254740991:raise ValueError('请输入有效的播放或点赞次数。')
    return n

def meta(raw):
    item={k:text(raw.get(k),450) for k in ('title','subject','tags','author','published','reason','target','principal','origin','result','product')}
    if not item['title']:raise ValueError('请填写素材标题。')
    item.update(url=link(raw.get('url')),views=count(raw.get('views')),likes=count(raw.get('likes')),authorized=raw.get('authorized') is True)
    return item

def visible(c,uid):
    items=[]
    for r in c.execute('select * from creative_assets where uid=? or shared=1 order by changed desc',(uid,)):
        own=r['uid']==uid
        item=exposed(r)
        items.append(dict(item,own=own,local=bool(own and r['path']),authorized=own and item.get('authorized',False)))
    items.extend(dict(row,own=False,local=False,authorized=False) for row in db.get(c,'creative.team',[]))
    return items

def one(c,uid,k):
    r=c.execute('select * from creative_assets where id=? and uid=?',(k,uid)).fetchone()
    if not r:raise ValueError('请先将素材收藏到本人素材库。')
    return r

def asset_path(c,k,space):
    item=one(c,space.MEMBER_ID,k)
    if not json.loads(item['meta'])['authorized']:raise ValueError('请先确认本人拥有使用许可。')
    if not item['path']:raise ValueError('请先关联本机素材。')
    path=Path(item['path']).resolve(strict=True)
    if not path.is_relative_to((space.UPLOAD_DIR/'library').resolve()) or not space.own_video(str(path)):
        raise ValueError('素材不可用。')
    return path

def ingest(space,raw):
    import editor,phash
    if not space.own_video(raw):raise ValueError('请选择本人成片或已导入的授权视频。')
    p=Path(raw).resolve(strict=True)
    duration,_=editor.probe(p)
    with p.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
    try:
        fp='-'.join(f"{phash.phash(str(editor.bin_dir/'ffmpeg.exe'),p,duration*t):016x}" for t in (.2,.5,.8))
    except (RuntimeError,OSError):fp=''
    return str(p),digest,fp

def archive(space,raw,digest,title):
    p=Path(raw)
    folder=space.UPLOAD_DIR/'library'/db.stamp()[:10]
    if not folder.resolve().is_relative_to(space.UPLOAD_DIR.resolve()):raise ValueError('素材目录异常。')
    folder.mkdir(parents=True,exist_ok=True)
    stem=re.sub(r'[^\w\u4e00-\u9fff -]', '', title)[:32].strip() or '素材'
    target=folder/(stem+'-'+digest[:16]+p.suffix.lower())
    if not target.exists():
        part=folder/(secrets.token_hex(12)+'.part')
        try:
            shutil.copyfile(p,part)
            with part.open('rb') as f:
                if hashlib.file_digest(f,'sha256').hexdigest()!=digest:raise ValueError('导入时源文件已变化，请重试。')
            part.replace(target)
        finally:part.unlink(missing_ok=True)
    return str(target)

def overlap(existing,item):
    if item['url'] and item['url']==existing['url']:return '同链接'
    if item['hash'] and item['hash']==existing['hash']:return '相同文件'
    x,y=item['fingerprint'],existing['fingerprint']
    if x and y and all(re.fullmatch('[0-9a-f]{16}(-[0-9a-f]{16}){2}',v) for v in [x,y]):
        distances=[(int(i,16)^int(j,16)).bit_count() for i,j in zip(x.split('-'),y.split('-'))]
        if sorted(distances)[1]<=8:return '画面近似'
    return ''

def duplicates(rows,item):
    return [dict(title=r['title'],reason=why,uses=r['uses'],latest=r['latest'],target=r['target'])
            for r in rows if r['id']!=item['id'] and (why:=overlap(r,item))]

def asset_action(space,op,p):
    uid=space.MEMBER_ID;k=text(p.get('id'),48)
    upload=None
    if op=='save':
        data=meta(p)
        if p.get('path'):
            if not data['authorized']:raise ValueError('请确认授权后导入视频。')
            upload=ingest(space,p['path'])
    with db.connection(True) as c:
        schema(c)
        if op=='list':
            rows=visible(c,uid)
            for row in rows:row['duplicates']=duplicates(rows,row)
            return rows
        if op=='save':
            old=one(c,uid,k) if k else None
            if old and old['changed']!=p.get('changed'):raise ValueError('已有更新，请刷新。')
            path,digest,fp=upload or ((old['path'],old['digest'],old['fingerprint']) if old else ('','',''))
            if not path and not data['url']:raise ValueError('请提供链接或本地视频。')
            ref=k or secrets.token_hex(12)
            candidate=dict(data,id=ref,hash=digest,fingerprint=fp)
            matches=duplicates(visible(c,uid),candidate)
            if matches and p.get('confirmed') is not True:return dict(matches=matches)
            same=next((x for x in c.execute('select * from creative_assets where uid=? and digest=? and id<>?',(uid,digest,ref)) if digest and x['path'] and Path(x['path']).is_file()),None)
            if same:path=same['path']
            elif upload:path=archive(space,path,digest,data['title'])
            c.execute('''insert into creative_assets(id,uid,changed,shared,meta,path,digest,fingerprint) values(?,?,?,?,?,?,?,?)
                    on conflict(id) do update set changed=excluded.changed,shared=excluded.shared,meta=excluded.meta,
                    path=excluded.path,digest=excluded.digest,fingerprint=excluded.fingerprint where uid=excluded.uid''',
                    (ref,uid,db.stamp(),int(p.get('shared') is True),db.pack(data),path,digest,fp))
            if not old:event(c,uid,'新增素材',ref)
            return dict(id=ref)
        item=one(c,uid,k)
        if op=='forget':
            c.execute('delete from creative_assets where id=? and uid=?',(k,uid))
            return True
        if op=='preview':
            return space.ark_api.media(str(asset_path(c,k,space)),space._FILE_ROOTS,space.VIDEO_EXT)
        if op=='use':
            data=json.loads(item['meta'])
            if not data['authorized']:raise ValueError('请先确认使用许可。')
            path=str(asset_path(c,k,space)) if item['path'] else ''
            from web.fetcher import _shares
            if not path and not list(_shares(data['url'])):
                raise ValueError('请填写支持的作品链接，或导入已获授权的本地视频。')
            c.execute('update creative_assets set uses=uses+1, latest=? where id=?',(db.stamp(),k))
            return dict(path=path,url=data['url'])
        raise ValueError('未知素材操作。')


def node_plan(data):
    """Build a portable plan using user-supplied RunningHub node and input identifiers."""
    if data['provider']!='RunningHub':return {}
    if not data['workflow'].isdigit():raise ValueError('请填写数字工作流 ID。')
    rows=[]
    for key in ('person','outfit','motion','prompt'):
        spec=data[key+'Node']
        if not data[key] and not spec:continue
        m=re.fullmatch(r'([0-9]{1,20})[.:]([a-zA-Z_][a-zA-Z0-9_]{0,70})',spec)
        if not m or not data[key]:raise ValueError('请补全各节点的值与编号，例如 6.image。')
        if any(r['nodeId']==m[1] and r['fieldName']==m[2] for r in rows):raise ValueError('节点输入重复。')
        rows.append(dict(nodeId=m[1],fieldName=m[2],fieldValue=data[key]))
    return dict(workflowId=data['workflow'],nodeInfoList=rows)

def bundle(uid,op,p):
    kind=p.get('kind')
    if kind not in ('caption','node','template'):raise ValueError('未知资料类型。')
    key=f'creative.{kind}.{uid}'
    with db.connection(op!='read') as c:
        docs=db.get(c,key,{})
        if op=='read':return list(reversed(docs.values()))
        ident=text(p.get('id'),100) or secrets.token_hex(12)
        if op=='remove':
            docs.pop(ident,None)
            db.setval(c,key,docs)
            return True
        if kind=='caption':
            clean={k:text(p.get(k),2500) for k in ('title','original','body','tags','translation','platform','tone')}
        elif kind=='node':
            clean={k:text(p.get(k),1400 if k=='prompt' else 180) for k in
                ('name','provider','workflow','person','outfit','motion','prompt','personNode','outfitNode','motionNode',
                 'promptNode','state','task','resolution','duration','cost','consistency','result','memo')}
            if not clean['name'] or not clean['person'] or not clean['motion'] or p.get('consent') is not True:
                raise ValueError('请填写项目、人物与动作，并确认人物和素材授权。')
            if clean['provider'] not in ('RunningHub','LibTV','本地制作'):raise ValueError('请选择创作服务。')
            clean.update(consent=True,plan={},pending=False)
            try:clean['plan']=node_plan(clean)
            except ValueError:
                if p.get('exportPlan') or clean['state']!='草稿':raise
                clean['pending']=True
        else:
            clean=template(p)
            if not clean.get('name'):raise ValueError('请输入模板名称。')
        record=dict(clean,id=ident,changed=db.stamp())
        docs.pop(ident,None)
        docs[ident]=record
        db.setval(c,key,docs)
        return record

def dispatch(u,p,space):
    if u.get('role') not in ('owner','staff') or space.MEMBER_ID!=u['id']:raise PermissionError
    op=p.get('action','list')
    if op.startswith('motion'):
        import motion
        return motion.dispatch(u,p,space)
    if op.startswith('board'):return board(space,op,p)
    if op in ('read','write','remove'):return bundle(u['id'],op,p)
    if op=='default':
        target=space.ROOT/'out'
        target.mkdir(exist_ok=True,parents=True)
        return space.remember_output(target)
    return asset_action(space,op,p)


# The canvas deliberately has no remote client. Assets live in a private table
# separate from the metadata distributed by team sync.
def board_schema(c):
    c.execute('''CREATE TABLE IF NOT EXISTS creative_boards(
        uid integer,id text,name text,changed text,revision integer,doc text,primary key(uid,id))''')
    c.execute('''CREATE TABLE IF NOT EXISTS creative_refs(
        uid integer,id text,kind text,name text,local text,jpg blob,primary key(uid,id))''')

def board_ref(c,uid,ident):
    r=c.execute('select * from creative_refs where uid=? and id=?',(uid,ident)).fetchone()
    if not r:raise ValueError('当前成员无法使用此参考素材，请重新选择。')
    return r

def board_number(v,lo,hi):
    n=float(v)
    if not lo<=n<=hi:raise ValueError('请核对节点坐标与分镜时长。')
    return round(n,3)

def clean_board(c,uid,p):
    t={k:text(p.get(k),n) for k,n in (
        ('name',100),('provider',32),('workflow',64),('aspect',12),('state',24),
        ('task',100),('cost',50),('memo',800),('consistency',30),('result',150),
        ('resolution',32),('duration',40))}
    if not t['name']:raise ValueError('请填写项目名称。')
    if t['provider'] not in ('本地制作','RunningHub','LibTV'):raise ValueError('请选择工具。')
    nodes,arcs=p.get('nodes'),p.get('links')
    if not isinstance(nodes,list) or not 2<=len(nodes)<=80 or not isinstance(arcs,list) or len(arcs)>320:
        raise ValueError('每个项目保留 2 至 80 个节点。')
    types={};items=[]
    for n in nodes:
        i=text(n['id'],32);kind=n['kind']
        if not re.fullmatch('[a-zA-Z0-9_-]{1,30}',i) or i in types or kind not in ('person','outfit','motion','shot','output'):
            raise ValueError('节点类型或编号无效。')
        types[i]=kind
        m={k:text(n.get(k),limit) for k,limit in [('title',70),('body',1400),('field',100),('service',200),('ref',32),('angle',36)]}
        m.update(id=i,kind=kind,x=board_number(n['x'],-50000,50000),y=board_number(n['y'],-50000,50000),seconds=board_number(n.get('seconds',5),.1,600))
        if m['ref']:
            r=board_ref(c,uid,m['ref'])
            if r['kind']!=('video' if kind in ('motion','output') else 'image'):raise ValueError('素材类型不匹配。')
            m['file']=r['name']
        # Keep the imported result distinct from the input. Older film nodes
        # stored their finished video in ref, and are upgraded on the next save.
        result=text(n.get('output'),32)
        if kind=='output' and m.get('ref') and not result:
            result=m.pop('ref')
            m.pop('file',None)
        if result:
            r=board_ref(c,uid,result)
            if r['kind'] not in ('image','video'):raise ValueError('此节点不支持该文件格式。')
            if result==m.get('ref'):raise ValueError('请分别选择参考素材和产出。')
            m.update(output=result,outputKind=r['kind'],outputName=r['name'])
        items.append(m)
    if list(types.values()).count('output')!=1 or 'shot' not in types.values():raise ValueError('请保留分镜和一个成片节点。')
    links=[];ports=set()
    for a,b in arcs:
        start,end=types.get(a),types.get(b)
        if not ((start in ('person','outfit','motion') and end=='shot') or (start=='shot' and end=='output')):
            raise ValueError('请按参考素材、分镜、成片的顺序连接。')
        if (a,b) in links or (start!='shot' and (start,b) in ports):raise ValueError('同一分镜的每类参考只连接一次。')
        links.append((a,b));ports.add((start,b))
    t.update(nodes=items,links=links,consent=p.get('consent') is True)
    return t

def board_export(t,api=False):
    if not t['consent']:raise ValueError('导出前请先核对人物、动作和全部素材授权。')
    idx={n['id']:n for n in t['nodes']}
    edges=t['links']
    frames=[];plans=[]
    for n in t['nodes']:
        if n['kind']!='shot' or not any(a==n['id'] for a,b in edges):continue
        sources={idx[a]['kind']:idx[a] for a,b in edges if b==n['id']}
        if not n['body']:raise ValueError('请补充「'+n['title']+'」的分镜描述。')
        def source_info(m):
            return {k:m.get(k,'') for k in ('title','body','file')}
        frames.append(dict(title=n['title'],seconds=n['seconds'],angle=n['angle'],prompt=n['body'],
                    reference=n.get('file',''),output=n.get('outputName',''),sources={k:source_info(v) for k,v in sources.items()}))
        if api:
            data=dict(workflow=t['workflow'],provider='RunningHub',prompt=n['body'],promptNode=n['field'])
            for key in ('person','motion','outfit'):
                m=sources.get(key,{})
                value=m.get('service') or ''
                if not value and (key!='outfit' or m.get('ref') or m.get('body')):
                    raise ValueError('请为「'+n['title']+'」连接已配置服务端输入的人物、动作及选用的造型。')
                if value and (re.search(r'[:\\]',value) or value.startswith('/') or '..' in value.split('/')):
                    raise ValueError('服务端素材名不能包含本机路径或外部网址。')
                data[key]=value;data[key+'Node']=m.get('field','') if value else ''
            plans.append(node_plan(data))
    if not frames:raise ValueError('请至少连接一个分镜到成片。')
    if api:
        if t['provider']!='RunningHub':raise ValueError('请选择 RunningHub。')
        return plans[0] if len(plans)==1 else plans
    return dict(name=t['name'],aspect=t['aspect'],shots=frames)

def board(space,op,p):
    import base64
    uid=space.MEMBER_ID
    key=text(p.get('id'),40)
    if op=='boardAttach':
        if p.get('consent') is not True:raise ValueError('请先确认人物及参考素材授权。')
        kind=p.get('kind');name=text(p.get('name'),130)
        if not name or re.search(r'[/\\:]',name):raise ValueError('请选择文件。')
        jpg=None;local=''
        if kind=='image':
            jpg=base64.b64decode(p.get('image',''),validate=True)
            if len(jpg)>685000 or not jpg.startswith(b'\xff\xd8\xff') or not jpg.endswith(b'\xff\xd9'):
                raise ValueError('参考图预览无效。')
        elif kind=='video':
            import editor
            path=editor.path_of(p['path'],space)
            import motion
            video_info=motion.inspect_media(path);local=str(path)
        else:raise ValueError('请选择图片或视频。')
        key=secrets.token_hex(12)
    with db.connection(True) as c:
        board_schema(c)
        if op=='boardAttach':
            c.execute('insert into creative_refs values(?,?,?,?,?,?)',(uid,key,kind,name,local,jpg))
            return dict(id=key,name=name,kind=kind,**(video_info if kind=='video' else {'original':False}))
        if op=='boardMedia':
            ref=board_ref(c,uid,key)
            if ref['kind']=='video':
                return space.ark_api.media(ref['local'],space._FILE_ROOTS,space.VIDEO_EXT)
            return dict(url='data:image/jpeg;base64,'+base64.b64encode(ref['jpg']).decode('ascii'))
        if op=='boardList':
            return [dict(r) for r in c.execute('select id,name,changed,revision from creative_boards where uid=? order by changed desc,rowid desc',(uid,))]
        old=c.execute('select * from creative_boards where uid=? and id=?',(uid,key)).fetchone() if key else None
        if key and not old:raise ValueError('该项目不可用，请刷新。')
        if op=='boardRead' and old:return json.loads(old['doc'])
        if old and old['revision']!=p.get('revision'):raise ValueError('项目已有更新，请重新打开。')
        if op=='boardDelete' and old:
            c.execute('delete from creative_boards where uid=? and id=?',(uid,key))
            return True
        if op=='boardFilm' and old:
            t=json.loads(old['doc'])
            if not t['consent']:raise ValueError('请先确认授权。')
            node=next((n for n in t['nodes'] if n['id']==p.get('node')),None)
            if not node:raise ValueError('找不到对应节点。')
            key=node.get('output') if p.get('output',bool(node.get('output'))) else node.get('ref')
            if not key:raise ValueError('请先选择本机视频。')
            media=board_ref(c,uid,key)
            if media['kind']!='video':raise ValueError('转入精细化制作需要视频文件。')
            import editor
            return dict(path=str(editor.path_of(media['local'],space)))
        if op=='boardExport' and old:return board_export(json.loads(old['doc']),p.get('api') is True)
        if op=='boardSave':
            t=clean_board(c,uid,p)
            t.update(id=key or secrets.token_hex(12),revision=(old['revision']+1 if old else 1),changed=db.stamp())
            c.execute('insert or replace into creative_boards values(?,?,?,?,?,?)',
                      (uid,t['id'],t['name'],t['changed'],t['revision'],db.pack(t)))
            return t
        raise ValueError('请先保存画布。')

