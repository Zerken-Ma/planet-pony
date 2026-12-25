"""Classify writing requests and validate generated shot lists without network access."""
import re
import json

def parse(text):
    if not text:return {}
    try:
        obj=json.loads(text[text.index('{'):text.rindex('}')+1])
        return obj if isinstance(obj,dict) else {}
    except (TypeError,ValueError,RecursionError):return {}

# Script drafts are a writing task, even if the requested lines contain a greeting or a time.
SCRIPT=re.compile(r'分镜|口播稿|脚本|短剧|镜头脚本|拍摄台本|视频台本|故事板|storyboard|(?:shorts?|reels?|video|tiktok)\s+script|script\s+(?:for|about)\b',re.I)
def script_capability(q):
    compact=re.sub(r'[\s，。？！、～,.!~?]+','',q).casefold()
    return bool(re.fullmatch(r'(?:你好|请问|小马|你|现在|目前|的|也|还|可以|会|能|能不能|会不会|帮忙|帮我|不|写|创作|生成|做|短视频|拍摄|视频|一个|一份)*(?:脚本|分镜|分镜脚本|剧本|口播稿)(?:的|能力|功能|上线|了吗|吗|嘛|不|么|没有|了|没|呀|呢|可以吗|能用吗)*',compact)
                and re.search(r'上线|能用|能力|功能|会不会|能不能|(?:会|能|可以).*?(?:吗|么|嘛|不|没)$|(?:你|小马)(?:现在)?(?:会|能|可以)写(?:脚本|分镜|分镜脚本)$',compact)
                and not re.search(r'来一|帮我写一|给我|写个|写一个|写一份',compact))

def script_style(q):
    # Local editing guidance only. The writer still receives one request.
    if re.search(r'剧情|情景剧|小剧场|短剧|反转|喜剧|故事片|对话剧',q):
        return '剧情短片。先用动作交代人物目的，再安排可见的阻碍、选择和结果。给反转埋一个能回看的细节，标清角色台词和反应镜头，保持道具与视线连续。'
    if re.search(r'带货|种草|商品|产品|转化|广告|好物|卖点|开箱|测评|对比',q):
        return '商品展示。尽早让观众看到使用场景，用一次可重复的演示突出一个卖点。对比用同样条件，缺少依据的效果不写，收尾只给一个符合用户目标的行动。'
    if re.search(r'教程|怎么做|科普|步骤|干货|教学|知识|技巧|避坑',q):
        return '教学演示。先展示可检验的目标，再按操作顺序拆镜。每个动作对应一个画面提示，给出常见错误和判断做对的信号，最后回看成品。'
    if re.search(r'数字人|口播|真人出镜|访谈|主持',q):
        return '口播。按真实说话节奏写短句，标明视线、手势、停顿与插入画面。字幕提炼重点，给专有名词留出阅读时间。'
    return '生活记录或通用短片。先让观众看见值得停留的瞬间，再用细节和现场声解释过程，结尾回应开场。'

def script_request(q,recent=()):
    if script_capability(q):return False
    if re.search(r'(?<![a-z])(?:python|bash|powershell|shell|javascript|bat|sql|nodejs)(?![a-z])|爬虫|编程脚本|自动化脚本|脚本报错',q,re.I):return False
    if re.search('(?:不用|别|不要|不需要)(?:再|给我|写|创作|生成|做|视频|短视频|任何|一个)*脚本',q):return False
    if re.search(r'^(?:请|麻烦|能否|帮我|把|将)*(?:翻译|译成|解释|分析|评价|点评)',q) and not re.search('创作|写一|重写|改成|改写',q):return False
    if re.search(r'(?:如何|怎么|什么是|什么叫).{0,8}(?:写|做|创作)?(?:脚本|分镜|口播稿)|(?:脚本|分镜)是什么',q) and not re.search('帮我写|给我写|举个例子',q):return False
    if SCRIPT.search(q):return True
    if re.search(r'(?:写|做|创作|设计|拍|策划|生成).{0,40}(?:短视频|口播|短片|短广告|短劇|短视频剧本)',q) and not re.search('标题|标签|文案|翻译',q):return True
    if re.search(r'(?:改成|换成|再来|再写|这版|上一版|缩到|缩短|精简|改为|镜头|开场|结尾|开头|旁白|翻拍|反转)',q):
        return any(t.get('role')=='assistant' and '分镜脚本' in t.get('content','') for t in recent[-2:])
    return False


def script_seconds(q):
    # Do not confuse a requested opening shot with the overall running time.
    units='零一二三四五六七八九'
    def convert(m):
        val=m[0].replace('两','二')
        if '十' in val:
            tens,ones=val.split('十')
            return str((units.index(tens) if tens else 1)*10+(units.index(ones) if ones else 0))
        return str(units.index(val))
    cn=r'[一二两三四五六七八九]'
    q=re.sub(r'(?:'+cn+r'?十'+cn+r'?|'+cn+r')(?=秒|分半|分钟)',convert,q)
    q=re.sub(r'(\d+)\s*分钟半',r'\1分半',q)
    q=q.replace('半分钟','30秒').replace('半分鐘','30秒')
    clean=re.sub(r'(?:前|头|开场|开头|片尾|结尾|每段|每个镜头|每镜|最后|片头|中间|结尾留|前面)\s*\d+\s*(?:秒|s\b)','',q,flags=re.I)
    # Prefer an explicit total over shot lengths in the same prompt.
    specified=re.search(r'(?:全片|总长|总时长|总共|合计|时长|缩短到|缩到|改成|改为)\s*(?:为|是|约|控制在|[：:])?\s*(\d+\s*(?:分半|分(?:钟)?\s*\d+\s*秒|分钟|秒|s\b))',clean,re.I)
    if specified:clean=specified[1]
    compound=re.search(r'(\d{1,2})\s*分(?:钟)?\s*(\d{1,2})\s*秒',clean)
    if compound:return int(compound[1])*60+int(compound[2])
    match=re.search(r'(?<![\d.])(\d{1,3})\s*(分钟|分半|秒钟?|mins?\b|minutes?\b|s(?:ec(?:ond)?s?)?\b)',clean,re.I)
    if not match:return None
    n=int(match[1]);unit=match[2].lower()
    if unit=='分半':return n*60+30
    return n*60 if unit=='分钟' or unit.startswith('m') else n


SCRIPT_RULES="""你是 PathPony 寻径小马的脚本助手。默认创作可直接用于 AI 生成视频的原创分镜。每镜写清主体外观、场景、景别、运动方向、开场和结束画面，保持角色、光线、道具的连续性。字幕留给后期叠加。仅在用户明确要求实拍时给现场拍摄建议。用用户要求的语言、平台、受众、时长、语气和素材限制，默认中文、竖屏、30秒。先交成品，不介绍功能。无题材时结合本次选中文字或最近一版，没有则自选低成本生活场景并标注示例。不要冒充看过视频、编造品牌效果、价格、数据或声称已发布。
每段一个可执行的动作，配景别、道具或机位、台词原句、短字幕和声音或剪辑提示。开场第一镜用具体可见的反常、问题或结果留住人，主体用实际演示、对照或故事推进，结尾兑现开场，有需要时给一个自然的下一步。竖屏建议9:16，字幕避开右侧控件和底部，静音也能看懂。口播短到能在对应时间读完，给动作和停顿留时间。无口播时用环境声、动作和字幕讲清楚。只提出可使用的原创或获授权素材。明确要求修改时保留用户没要求改动的部分。
根据制作方式选择写法，用户指定的创作意图和格式优先。面向短视频信息流，尽量在前三秒让观众知道能看到什么。广告可用前六秒建立吸引力，产品自然出现在动作里。教程和故事不要强加购买引导。为 Shorts 把字幕、口播和画面变化同步，画外音补充镜头没有交代的信息。数字人的表情动作要可执行。写完逐镜核对总时长、台词可读性、人数、场地和素材限制，修改到可生成后交稿。
只返回一个JSON对象。标准结构 {"title":"可直接用的标题","brief":"受众、场景或假设，一句话","shots":[{"seconds":3,"visual":"机位、画面和动作","voice":"台词原句或无口播","caption":"屏幕文字或无字幕","sound":"声音或剪辑"}],"note":"一项生成注意事项或可替换的开场提示词"}。shots每段seconds为正整数，合计必须等于时长要求。通常3到8段。若明确只要口播、指定其他格式或多版本，改为{"custom":"符合要求的纯文本成品"}。不输出链接、内部思考或额外解释。"""

def render_script(raw,seconds):
    if not isinstance(raw,str) or not raw.strip() or re.search(r'(?i)https?://|www\.|<script|已(?:替你|为你)?(?:上传|发送|发布|保存|修改|删除)',raw):
        raise ValueError('没有取得可核对的脚本，请检查个人模型设置或调整题材。')
    obj=parse(raw)
    if not obj:
        if raw.lstrip().startswith(('{','[','\x60\x60\x60')):raise ValueError('脚本结构不完整，请缩短题材后重试。')
        return raw.strip(),[]
    def clean(v):
        return ' '.join(v.split()) if isinstance(v,str) else ''
    if clean(obj.get('custom')):return obj['custom'].strip(),[]
    shots=obj.get('shots')
    if not isinstance(shots,list) or not 1<=len(shots)<=50:raise ValueError('未取得可用分镜，请补充希望拍摄的内容。')
    rows=[];total=0
    for item in shots:
        if not isinstance(item,dict):raise ValueError('分镜内容不完整。')
        duration=item.get('seconds')
        if type(duration)!=int or not 0<duration<=3600:raise ValueError('分镜时长无效，请换一种时长要求。')
        cells=[clean(item.get(k)) for k in ('visual','voice','caption','sound')]
        if not all(cells):raise ValueError('分镜缺少画面、台词、字幕或声音信息。')
        rows.append([f'{total}–{total+duration} 秒',*cells])
        total+=duration
    title=clean(obj.get('title'))
    lines=[f'分镜脚本 · {total} 秒'+(' · '+title if title else '')]
    if seconds and total!=seconds:lines.append(f'这版比目标 {seconds} 秒'+('长' if total>seconds else '短')+f' {abs(seconds-total)} 秒，拍摄前请调整。')
    if clean(obj.get('brief')):lines.append(clean(obj['brief']))
    for span,image,voice,caption,sound in rows:
        lines.append(f'\n{span}　{image}\n口播　{voice}\n字幕　{caption}\n声音与剪辑　{sound}')
    if clean(obj.get('note')):lines.append('\n制作提示　'+clean(obj['note']))
    return '\n'.join(lines),rows
