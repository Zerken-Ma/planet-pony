"""Personal OneAPI profiles. The server binds the profile to an authenticated Ark member."""
import json, re, threading, secrets, zlib, struct, subprocess, ssl
import oneapi_http
import os
from urllib.error import HTTPError, URLError
from http.client import HTTPException
from appdb import connection, get, setval, stamp
from web import copywriter as cw
from web.vault import seal, unseal

URL=oneapi_http.ROOT+'/v1'
DEFAULT=os.environ.get('PONY_DEFAULT_MODEL','').strip() or '请先选择模型'
ROLES=('assistant','vision','writer','translation')
_locks=[threading.RLock() for _ in range(31)]
def _slot(uid):
    return 'ai.user.'+str(int(uid))

def initial(uid):
    doc={'catalog':[], 'choices':{'default':DEFAULT},'verified':{},'rev':0,'secret':''}
    # A legacy local profile belonged to the original single owner. Never inherit a file,
    # environment variable or an administrator credential into another account.
    if uid==1 and cw.SETTINGS_FILE.is_file():
        try:
            legacy=json.loads(cw.SETTINGS_FILE.read_text(encoding='utf-8-sig'))
            stored=[p.get('key') for p in legacy['providers'].values() if p.get('key')]
            keys={unseal(x) for x in stored if isinstance(x,str) and x.startswith('dpapi:')}
            if stored and '' not in keys and len(keys)==1 and all(isinstance(x,str) and x.startswith('dpapi:') for x in stored) and all(
                 p.get('base_url',URL).rstrip('/')==URL for p in legacy['providers'].values()):
                doc['secret']=stored[0]
                doc['legacy']='已识别本机所有者保存的密钥。点「获取并验证」启用新模型，历史记录保留。'
            elif stored:doc['legacy']='旧配置有不同来源或多个密钥。请绑定自己的个人密钥，原任务保留。'
        except (ValueError,KeyError,TypeError,AttributeError,OSError):pass
    return doc

def read(uid):
    with connection() as c:doc=get(c,_slot(uid))
    return doc if doc is not None else initial(uid)

def selected(doc):
    choices=doc['choices']
    return {role:choices.get(role) or choices.get('default') or DEFAULT for role in ROLES}

def ready(doc):
    return bool(doc.get('secret') and all(m in doc['verified'] for m in set(selected(doc).values())))

LEVELS=('max','xhigh','high','medium','low','minimal','none')
def highest(name,declared=(),ceiling=None):
    if isinstance(ceiling,str) and ceiling.casefold() in LEVELS:return ceiling.casefold()
    known=tokens(declared) if not isinstance(declared,set) else declared
    for level in LEVELS:
        if level in known:return level
    if re.match(r'^gpt-(?:5\.[1-9]|6)(?:[.-]|$)',name,re.I):return 'xhigh'
    return 'max'

def effort(doc,name):
    row=next((r for r in doc['catalog'] if r['id']==name),{})
    return 'auto' if row.get('effort')=='auto' else highest(name,ceiling=row.get('effort'))

def describe(doc):
    names=selected(doc)
    key=unseal(doc.get('secret',''))
    return dict(defaultModel=DEFAULT, configured=bool(key and ready(doc)),hasKey=bool(key),models=doc['catalog'],
                choices=doc['choices'], effective=names, verified=doc['verified'], rev=doc['rev'],
                updated=doc.get('updated',''), effort='highest', legacy=doc.get('legacy',''),excluded=doc.get('excluded',0))

def provider(doc,role):
    m=selected(doc)[role]
    key=unseal(doc['secret']) if ready(doc) else ''
    verified=doc['verified'].get(m,{})
    return cw._ProviderConfig(name='个人模型服务',kind='vision+text',model=m,key=key,
        only_images=verified.get('mode')=='image' and any(r['id']==m and r['input']=='image' for r in doc['catalog']),
        base_url=URL,effort=effort(doc,m),capability=verified.get('mode',''),revision=doc['rev'])

def settings(uid,purpose='writer'):
    doc=read(uid)
    return dict(lang='en',writer_provider='deepseek',vision_provider='gemini',
        source='local' if ready(doc) else 'none',providers={'gemini':provider(doc,'vision'),'deepseek':provider(doc,purpose)})

def tokens(v):
    if isinstance(v,dict):v=[k for k,x in v.items() if x is True]
    if isinstance(v,list):return {x.lower() for x in v if isinstance(x,str)}
    if isinstance(v,str):return set(re.split(r'[, /;|+]',v.lower()))
    return set()

def model_list(key):
    try:
        raw=oneapi_http.fetch(URL+'/models',{'Authorization':'Bearer '+key,'Accept':'application/json'},None,16,cw._HTTP)
        if len(raw)>4194304:raise ValueError
        value=json.loads(raw)
        rows=value if isinstance(value,list) else value.get('data',value.get('models'))
        if not isinstance(rows,list):raise ValueError
    except HTTPError as e:
        e.close()
        if e.code in (401,403):raise ValueError('模型网关拒绝了这把 Key，请检查密钥和分组权限。') from None
        raise ValueError('模型列表暂不可用，网关返回 HTTP '+str(e.code)+'。') from None
    except oneapi_http.Problem as exc:
        raise ValueError('读取模型列表失败。'+str(exc)) from None
    except (AttributeError,TypeError,ValueError,RecursionError):raise ValueError('网关返回的模型列表格式无法识别。') from None
    allowed={};excluded=0
    for row in rows:
        if isinstance(row,str):row={'id':row}
        if not isinstance(row,dict):continue
        name=cw._setting_model(row.get('id') or row.get('name'))
        if not name or name in {'__proto__','constructor','prototype'} or len(name)>180 or key in name or re.search(r'(^sk-|bearer |://)',name,re.I):continue
        if name in allowed:continue
        def info(k):
            for block in (row,row.get('capabilities'),row.get('metadata'),row.get('architecture')):
                if isinstance(block,dict) and k in block:return block[k]
        mods=tokens(info('input_modalities') or info('supported_input_modalities'))
        media=info('modalities')
        if not mods and isinstance(media,dict):mods=tokens(media.get('input'))
        if not mods and isinstance(media,list):mods=tokens(media)
        images=bool(mods.intersection({'image','images','image_url','vision'})) or info('supports_vision') is True or info('supports_image') is True
        videos=bool(mods.intersection({'video','videos','video_url'})) or info('supports_video') is True
        efforts=tokens(info('reasoning_efforts') or info('supported_reasoning_efforts') or info('reasoning_effort_levels'))
        level=highest(name,efforts,info('max_reasoning_effort') or info('highest_reasoning_effort'))
        if info('supports_reasoning_effort') is False:level='auto'
        if (not (images or videos) and (mods or (info('supports_vision') is False and info('supports_video') is False))) or info('enabled') is False:
            excluded+=1;continue
        allowed[name]=('video' if videos and not images else 'image' if images and not videos else 'both' if images else 'unknown',level)
    result=[{'id':m,'input':allowed[m][0],'effort':allowed[m][1]} for m in sorted(allowed,key=lambda m:(m!=DEFAULT,m.casefold()))]
    return result,excluded

def challenge():
    palette={'red':(255,0,0),'blue':(0,0,255),'yellow':(255,255,0),'green':(0,180,0),'black':(0,0,0),'white':(255,255,255)}
    answer=secrets.SystemRandom().sample(list(palette),4)
    def chunk(kind,data):
        return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data))
    line=b'\x00'+b''.join(bytes(palette[k])*96 for k in answer)
    image=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',384,192,8,2,0,0,0))
           +chunk(b'IDAT',zlib.compress(line*192))+chunk(b'IEND',b''))
    return image,answer

def preview_clip(frames):
    ffmpeg,_=cw.find_ffmpeg(None)
    try:
        return subprocess.run([str(ffmpeg),'-v','error','-f','image2pipe','-framerate','2','-i','pipe:0','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],
            input=frames,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=30,check=True,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
    except (OSError,subprocess.SubprocessError):raise ValueError('关键帧打包失败。') from None

def video_sample(png):
    ffmpeg,_=cw.find_ffmpeg(None)
    return subprocess.run([str(ffmpeg),'-v','error','-f','image2pipe','-i','pipe:0','-vf','tpad=stop_mode=clone:stop_duration=1',
        '-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],
        input=png,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=15,check=True,
        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout

def verify(key,name,mode,level=None):
    level=level or highest(name)
    # A successful HTTP response alone cannot establish that the model read the input.
    png,answer=challenge()
    prompt=('Read four vertical stripes from left to right. Reply only as a JSON object with "colors", an array of '
            'four lowercase names chosen from red, blue, yellow, green, black, white. No explanation.')
    item=cw._ProviderConfig(base_url=URL,model=name,key=key,effort=level)
    modes=['video'] if mode=='video' else ['image'] if mode=='image' else ['image','video']
    denied=[]
    for move in modes:
        try:
            media=('image/png',png) if move=='image' else ('video/mp4',video_sample(png))
            obj=cw._gateway_request('openai',item,prompt,[media],45)
            reply=cw._json_text(cw._extract_text(obj,'openai'))
            if reply.get('colors')==answer:return {'mode':move,'at':stamp(),'effort':level}
        except cw._Rejected as exc:
            why=getattr(exc,'reason','')
            if why and ('档' in why or '权限' in why):raise ValueError(why+'（HTTP '+str(exc.code)+'）') from None
            if exc.code in (400,415,422) and '档' not in why:
                denied.append(move)
                if move!=modes[-1]:continue
                if len(denied)==2:
                    raise ValueError('图片和短片请求都被拒绝（HTTP '+str(exc.code)+'）。网关未明确不兼容的参数，请核对图片、视频与推理档位支持。') from None
            raise ValueError((why or '网关拒绝了多模态验证。')+'（HTTP '+str(exc.code)+'）请检查模型或改选。') from None
        except (OSError,subprocess.SubprocessError):raise ValueError('本机未能生成验证短片，请重试。') from None
        except cw.CopyError as exc:
            if exc.message!=cw._BAD_FORMAT:raise ValueError(exc.message) from None
        except (ValueError,AttributeError):pass
    raise ValueError('模型未正确识别合成测试素材。请重试或选择其他模型。')

def configure(uid,payload):
    op=payload.get('action','read')
    if op=='read':return describe(read(uid))
    if op not in ('clear','connect','refresh','apply','check'):raise ValueError('未知的模型设置操作。')
    with _locks[uid%len(_locks)]:
        doc=read(uid)
        if doc['rev']!=payload.get('rev'):raise ValueError('配置已更新，请重新打开个人设置。')
        def commit():
            doc['rev']+=1
            with connection(True) as c:setval(c,_slot(uid),doc)
            return describe(doc)
        if op=='clear':
            doc=initial(0);doc['rev']=payload['rev'];return commit()
        fresh=cw._setting_key(payload.get('key'))
        if payload.get('key') and not fresh:raise ValueError('密钥格式有误，请检查是否含空格或换行。')
        key=fresh or unseal(doc['secret'])
        if not key:raise ValueError('请先填写个人 OneAPI Key。')
        if fresh and op!='connect':raise ValueError('请先保存密钥。')
        if op in ('connect','refresh','check'):
            catalog,excluded=model_list(key)
            if fresh and fresh!=unseal(doc['secret']):
                doc=initial(0);doc['rev']=payload['rev'];doc['secret']=seal(fresh)
            visible={r['id'] for r in catalog}
            media_modes={r['id']:r['input'] for r in catalog}
            doc['verified']={k:v for k,v in doc['verified'].items() if k in visible and
                             media_modes[k] in ('both','unknown',v.get('mode')) and
                             v.get('effort','max')==effort({'catalog':catalog},k)}
            doc.update(catalog=catalog,excluded=excluded,updated=stamp(),legacy='')
            if op=='refresh':
                result=commit()
                if not visible:result['warning']='未找到符合条件的模型，请核对分组或重新获取。'
                elif not visible.issuperset(selected(doc).values()):result['warning']='当前列表已不包含所选模型，请重新选择并保存。'
                return result
        options={r['id']:r['input'] for r in doc['catalog']}
        if op=='apply':
            changes=payload.get('choices')
            if not isinstance(changes,dict) or not changes.get('default'):raise ValueError('请选择「全部 AI 功能」使用的模型。')
            proposed={k:changes[k] for k in ('default',*ROLES) if changes.get(k)}
            if not isinstance(proposed['default'],str) or (proposed['default'] not in options and proposed['default']!=doc['choices'].get('default')):
                raise ValueError('只能选择当前账号模型列表中的项目，请重新获取。')
        else:
            proposed=dict(doc['choices'])
        todo=list(dict.fromkeys(selected({'choices':proposed}).values())) if all(isinstance(x,str) for x in proposed.values()) else []
        if not todo or any(m not in options for m in todo):
            if op=='apply':raise ValueError('只能选择当前账号模型列表中的项目，请重新获取。')
            result=commit()
            result['warning']='已读取 '+str(len(options))+' 个可用模型，请在下方选择后保存。' if options else '未找到符合条件的模型，请核对分组或重新获取。'
            return result
        proven=dict(doc['verified'])
        for name in todo:
            if op=='apply' and name in proven and proven[name].get('effort','max')==effort(doc,name):continue
            try:proven[name]=verify(key,name,options[name],effort(doc,name))
            except ValueError as exc:
                if op=='apply':raise ValueError('原设置已保留。'+name+' 验证失败。'+str(exc)) from None
                if (op=='check' or proposed!=doc['choices']) and ready(doc):
                    result=describe(read(uid));result['warning']=name+' 本次未通过，原设置已保留。'+str(exc);return result
                doc['verified'].pop(name,None)
                result=commit();result['warning']=name+' 验证失败。'+str(exc);return result
        if op=='apply':doc['explicitDefault']=True
        doc.update(choices=proposed,verified=proven)
        return commit()

