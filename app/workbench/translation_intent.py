"""Translation intent detection without credentials, storage or model calls."""
import re
from storyboard import script_request

_LANG=r'(?:简体中文|繁体中文|普通话|粤语|广东话|中[文语]|汉语|英[文语]|法[文语]|日[文语]|韩[文语]|德[文语]|俄[文语]|西班牙语|西语|葡萄牙语|葡语|意大利语|泰语|越南语|印尼语|印地语|马来语|阿拉伯语|土耳其语|乌克兰语|波兰语|荷兰语|希腊语|菲律宾语|瑞典语|丹麦语|English|Chinese|Japanese|French|German|Spanish|Korean|Portuguese|Russian|Cantonese)'
_TRANS_MARK=re.compile(r'翻译|翻譯|翻成|译成|译为|中译英|英译中|\btranslate\b',re.I)
_LANG_ONLY=re.compile(r'(?:请|帮我|麻烦|用|改成|换成|再来|来|我要|我想要|换|再|一版|翻译成|翻成|译成|成|要|就)*+('+_LANG+r')(?:版|的|吧|呢|就行|可以吗|谢谢)*+',re.I)

def translation_request(q,previous):
    """A pending request lasts one turn unless the user asks for continuous translation."""
    compact=re.sub(r'[\s。？！，、,.!~?]+','',q)
    if re.fullmatch(r'(?:请|先|我想)?(?:退出|停止|结束|关闭|取消|不用|不需要|不再|别|不要)(?:继续|自动|连续|帮我|给我)?(?:翻译|翻译模式|翻译了|翻了|译了|了)?(?:吧|谢谢)?|换个话题|正常聊天|恢复聊天',compact):
        if previous or '翻译' in compact:return {},'好的，已退出翻译。'
        return None
    pending=bool(previous and (not previous.get('text') or previous.get('continuous')))
    marker=_TRANS_MARK.search(q)
    header,sep,body=re.match(r'^([^:：\n]*)([:：\n]?)(.*)$',q,re.S).groups()
    if not (_TRANS_MARK.search(header) or pending and _LANG_ONLY.fullmatch(header.strip())):
        header=q;sep=body=''
    if not body.strip() and re.search(r'(?:\bTD\b|选中|当前|这条|这段|刚生成|这版).{0,8}(?:文案|字幕|推荐词|译文|原视频)|(?:翻译|译成).{0,8}(?:TD|选中的|当前文案)|TD.{0,6}翻译',header,re.I):
        return None
    if re.match(r'^(?:不用|不要|不需要|别)翻译',compact):return None
    if marker and marker.start() and script_request(q) and not re.search(r'把|将|用|译成|翻成',header):return None
    if not marker and not previous and not re.search(r'用.+怎么说',q):return None
    state=dict(target=previous.get('target','') if pending else '',continuous=bool(previous.get('continuous')),text='')
    def ask():
        if state['continuous']:
            return state,'好，接下来我会逐句翻译。发“退出翻译”就可以恢复聊天。'
        if state['target']:return state,'可以，直接发原文就行，我会翻成'+state['target']+'。'
        return state,'可以，把原文和想译成的语言发在这里就行。没指定时，中文译成英文，其他语言译成中文。'
    if previous and (language:=_LANG_ONLY.fullmatch(compact)):
        state.update(target=language[1],text=previous.get('text','') if not pending else '')
        return (state,'') if state['text'] else ask()
    if marker and re.search(r'接下来|以后|后续|之后|每句|每条|逐句|连续|一直|开启翻译模式|进入翻译模式',header):
        state['continuous']=True
    if mode:=re.search(r'中译英|英译中',header):state['target']='英语' if mode[0]=='中译英' else '中文'
    if target:=re.search(r'(?:翻译成|翻成|译成|译为|翻译为|翻译到|翻译(?:一下|下)?|用|into\s+|to\s+)\s*('+_LANG+r')',header,re.I):
        state['target']=target[1]
    if sep and body.strip():
        state['text']=body.strip()
        if not marker:state['target']=header.strip()
        return state,''
    if said:=re.fullmatch(r'(.+?)用('+_LANG+r')怎么说[？?]?',q):
        state.update(text=said[1].strip(),target=said[2])
        return state,''
    if not marker:
        if not pending:return None
        state['text']=q
        return state,''
    if re.search(r'(?:输入|发给你|发一句|发一段|说一句|给你一句|给你发|一句话给你).{0,16}(?:你|帮我)?翻译|翻译.{0,10}(?:我输入|我发的|我接下来|下句话|下一句)|^(?:能否|可以|你会|你能|支持).{0,10}翻译.{0,3}[吗么嘛]$',compact):
        return ask()
    left=q[:marker.start()].strip(' ，,。！!「」“”"')
    right=q[marker.end():].strip(' ，,。！!「」“”"')
    intro=r'(?:小马|我想|让你|用你|请问|请|可以|能不能|你能|你会|你|能|会|支持|给我|帮我|麻烦你|麻烦|劳驾|我需要|我要|继续|做|当个|当|再|一下|现在|，|,|\s)'
    if re.fullmatch(intro+r'++',left):left=''
    else:left=re.sub(r'^'+intro+r'*+(?:把|将)','',left)
    left=re.sub(r'(?:帮我|请|麻烦|给我)$','',left).rstrip(' ，,')
    right=re.sub(r'^(?:一下|下(?=\s|$))?\s*','',right)
    if state['target']:right=re.sub(r'^(?:为|到|成|into\s+|to\s+)?\s*','',right,flags=re.I)
    if state['target'] and right.lower().startswith(state['target'].lower()):right=right[len(state['target']):].lstrip(' ，,')
    if end:=re.search(r'(?:\s+into\s+|\s+to\s+|译成|翻成|成)('+_LANG+r')$',right,re.I):
        state['target']=end[1];right=right[:end.start()].strip()
    filler=r'(?:这|那|后|以下|下面|上面|上一|一下|一|个|条|句子|句|段|话|文字|语句|文本|内容|原文|功能|模式|吗|不|么|嘛|吧|呢|呀|啊|可以|好吗|的|了|？|\?|\s)*+'
    if re.fullmatch(filler,left):left=''
    if re.fullmatch(filler,right):right=''
    if state['continuous'] and re.search(r'每句|每条|逐句|连续|一直|翻译模式|接下来|以后|后续|之后',q):return ask()
    text=left or right
    if not text:return ask()
    state['text']=text
    return state,''
