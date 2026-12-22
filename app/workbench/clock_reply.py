"""本地时间/日期问答，不联网、不调用模型、不依赖 tzdata。

对外只提供一个函数：answer(question, now=None) -> str | None

- 只处理单纯的“现在几点 / 今天几号 / 今天星期几 / 北京时间”等问法。
- 问新闻、采集时间、定时计划、业务数据、时差换算等混合意图一律返回 None，
  交给现有 Agent 正常流程，不在这里猜。
- 默认北京时间（固定 UTC+8）。仅支持无夏令时且时区唯一的少数地区；对不明确、
  有夏令时或多时区的地点返回 None，绝不拿北京时间冒充。
- Windows 嵌入 Python 可能没有 tzdata，因此只用 datetime.timezone 固定偏移。
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Optional

_UTC = timezone.utc

# 同一时区只占一行；命中的地点超过一行视为“同时问了两个时区”，返回 None。
_ZONES = (
    (("北京", "中国", "国内", "上海", "广州", "深圳", "杭州", "成都", "武汉", "西安", "重庆",
      "南京", "天津", "苏州", "郑州", "长沙", "青岛", "厦门", "福州", "昆明", "贵阳", "南宁",
      "海口", "哈尔滨", "沈阳", "长春", "大连", "济南", "太原", "石家庄", "合肥", "南昌", "兰州",
      "银川", "西宁", "呼和浩特", "无锡", "宁波"), 480, "北京时间"),
    (("香港",), 480, "香港时间"),
    (("澳门",), 480, "澳门时间"),
    (("台北", "台湾"), 480, "台北时间"),
    (("东京", "日本"), 540, "东京时间"),
    (("首尔", "韩国"), 540, "首尔时间"),
    (("新加坡",), 480, "新加坡时间"),
    (("吉隆坡", "马来西亚"), 480, "吉隆坡时间"),
    (("曼谷", "泰国"), 420, "曼谷时间"),
    (("河内", "越南"), 420, "河内时间"),
    (("雅加达",), 420, "雅加达时间"),
    (("新德里", "孟买", "印度"), 330, "印度时间"),
    (("迪拜", "阿联酋"), 240, "迪拜时间"),
    (("莫斯科",), 180, "莫斯科时间"),
    (("伊斯坦布尔", "土耳其"), 180, "伊斯坦布尔时间"),
    (("利雅得", "沙特", "沙特阿拉伯"), 180, "利雅得时间"),
    (("内罗毕", "肯尼亚"), 180, "内罗毕时间"),
    (("约翰内斯堡", "南非"), 120, "南非时间"),
    (("UTC", "GMT", "格林尼治", "格林威治", "协调世界时", "世界时"), 0, "UTC时间"),
)

# 有夏令时、跨多个时区或容易混淆的地点：明确不接，避免把北京时间当成当地时间。
_UNSUPPORTED = re.compile(
    r"美国|纽约|洛杉矶|旧金山|西雅图|芝加哥|丹佛|迈阿密|华盛顿|波士顿|休斯敦|拉斯维加斯|亚特兰大|费城|"
    r"加拿大|多伦多|温哥华|蒙特利尔|卡尔加里|"
    r"英国|伦敦|曼彻斯特|爱丁堡|法国|巴黎|德国|柏林|法兰克福|慕尼黑|意大利|罗马|米兰|"
    r"西班牙|马德里|巴塞罗那|葡萄牙|里斯本|荷兰|阿姆斯特丹|比利时|布鲁塞尔|瑞士|苏黎世|日内瓦|"
    r"奥地利|维也纳|瑞典|斯德哥尔摩|挪威|奥斯陆|丹麦|哥本哈根|芬兰|赫尔辛基|波兰|华沙|"
    r"捷克|布拉格|匈牙利|布达佩斯|希腊|雅典|爱尔兰|都柏林|"
    r"澳大利亚|澳洲|悉尼|墨尔本|布里斯班|珀斯|新西兰|奥克兰|惠灵顿|"
    r"智利|圣地亚哥|埃及|开罗|墨西哥|墨西哥城|巴西|里约|圣保罗|阿根廷|布宜诺斯艾利斯|"
    r"哥伦比亚|波哥大|秘鲁|利马|俄罗斯|叶卡捷琳堡|新西伯利亚|符拉迪沃斯托克|海参崴|"
    r"印度尼西亚|印尼|欧洲|美洲|非洲|海外|国外|境外|美东|美西|美中|太平洋时间|东部时间|"
    r"中部时间|山地时间|时区|时差",
    re.IGNORECASE,
)

# 问“现在几点/什么时间”的强意图；findall 用于拒绝同一句里重复问多个时间。
_TIME_INTENT = re.compile(
    r"几点|几时|什么时间|啥时间|什么时刻|啥时刻|什么钟点|啥钟点|现在时间|当前时间|目前时间|"
    r"此刻时间|现在时刻|当前时刻|报时|时间(?:是|为)?(?:多少|什么)|"
    r"(?:现在|当前|这会儿|此刻)(?:是)?(?:什么|啥)时候(?:了)?",
    re.IGNORECASE,
)
# 只用于发现同一句里重复问时间（避免“现在几点，东京几点”只答一边）。
_STRONG_TIME = re.compile(r"几点|几时|什么时间|啥时间|什么时刻|啥时刻|什么钟点|啥钟点|什么时候|啥时候")
_DATE_INTENT = re.compile(r"几月|几号|多少号|几日|多少日|日期|哪一天|哪日|哪天|几月几[号日]")
_WEEKDAY_INTENT = re.compile(r"星期几|周几|礼拜几|什么星期|啥星期")
# “北京时间”“东京时间”“UTC时间”这类整词本身就是在问时间，由 _zone 的 explicit 标记处理。

# 明确不是“单纯问现在时间/日期”的词：出现就直接交给正常流程。
_MIXED = re.compile(
    r"新闻|热搜|热词|热点|话题|趋势|榜单|排行|排名|数据|看板|账号|粉丝|播放|作品|视频|文案|翻译|"
    r"采集|定时|计划|任务|要求|发布|上线|开播|直播|比赛|比分|天气|气温|温度|降雨|股价|股票|汇率|"
    r"行情|收盘|开盘|日程|会议|开会|提醒|预约|航班|列车|排队|开始|结束|截止|保存|文档|表格|导出|"
    r"下载|分析|复盘|为什么|怎么|如何|生成|制作|整理|农历|阴历|生肖|八字|换算|转换|相差|"
    r"tikhub|tiktok|抖音|公众号|文章|方案|合同|工资|下班|上班|上课|放学|出发|到达|多久|"
    r"几号开始|几点开始|第几|几号楼|哪个城市",
    re.IGNORECASE,
)

# 允许出现在“单纯时间/日期问句”里的词。全部剥掉后必须什么都不剩，否则返回 None。
_ALLOWED = sorted({
    "几月几号", "几月几日", "几点几分", "几点几秒", "几点钟", "几点", "几时", "几分", "几秒",
    "几月", "几号", "几日", "星期几", "周几", "礼拜几", "什么时间", "啥时间", "什么时刻", "啥时刻",
    "什么钟点", "啥钟点", "现在时间", "当前时间", "目前时间", "此刻时间", "现在时刻", "当前时刻",
    "什么时候", "啥时候", "多少号", "多少日", "哪一天", "哪日", "哪天",
    "时间", "时刻", "钟点", "日期", "多少", "什么", "啥", "几", "点", "分", "秒", "钟", "号", "日", "月",
    "星期", "礼拜", "周", "今天", "今日", "本日", "现在", "当前", "目前", "此刻", "这会儿", "这时",
    "请问", "请", "小马", "麻烦", "帮我", "帮忙", "帮", "我", "查一下", "看一下", "问一下", "问下",
    "告诉我", "告诉", "报时", "一下", "是", "有", "的", "了", "吗", "呢", "啊", "呀", "吧", "嘛",
    "哦", "喔", "噢", "哈", "啦", "咯", "喽", "呐", "嗯", "诶", "谢谢", "感谢", "阳历", "公历",
    "UTC", "GMT", "格林尼治", "格林威治", "协调世界时", "世界时", "世界时间",
} | {alias for aliases, _, _ in _ZONES for alias in aliases}, key=len, reverse=True)
_ALLOWED_RE = re.compile("|".join(re.escape(w) for w in _ALLOWED), re.IGNORECASE)
_PUNCT_RE = re.compile(r"[\s，。！？、,.!?~～:：;；“”\"'‘’（）()【】\[\]《》<>…—\-·]+")

_WEEKDAYS = ("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")
_NOW_WORD = re.compile(r"现在|当前|目前|此刻|这会儿|这时")
_TODAY_WORD = re.compile(r"今天|今日|本日")


def _as_utc(now) -> datetime:
    """把 now 规整为 UTC 时刻。

    None 用当前时间；带时区的 datetime 按其时区；naive datetime 视为北京时间墙钟；
    数字按 Unix 时间戳。其余类型报 TypeError，避免悄悄拿错时间。
    """
    if now is None:
        return datetime.now(_UTC)
    if isinstance(now, datetime):
        if now.tzinfo is None or now.utcoffset() is None:
            # 默认口径是北京时间，调用方给 naive 时间时按北京时间解释。
            return now.replace(tzinfo=timezone(timedelta(minutes=480))).astimezone(_UTC)
        return now.astimezone(_UTC)
    if isinstance(now, (int, float)) and not isinstance(now, bool):
        return datetime.fromtimestamp(now, _UTC)
    raise TypeError("now 必须是 datetime、Unix 时间戳或 None")


def _zone(text: str):
    """返回 ((offset_minutes, label), explicit)；地点不明确/不支持时返回 None。

    explicit 表示问题里明确提到了地点/时区（而不是走默认北京时间）。
    """
    if _UNSUPPORTED.search(text):
        return None
    matched = []
    folded = text.casefold()
    for aliases, offset, label in _ZONES:
        if any(alias.casefold() in folded for alias in aliases):
            matched.append((offset, label))
    if len(matched) > 1:
        return None
    if matched:
        return matched[0], True
    return (480, "北京时间"), False  # 未指定地点，按默认北京时间


def _residual(text: str) -> str:
    """剥掉问句里的允许词、标点和表情，返回仍然带含义的剩余内容。"""
    previous = None
    current = text
    while previous != current:
        previous = current
        current = _ALLOWED_RE.sub("", current)
    current = _PUNCT_RE.sub("", current)
    # 剩下的只有文字或数字才算“混合内容”；纯表情不阻止回答。
    return "".join(ch for ch in current if ch.isalnum() or "\u4e00" <= ch <= "\u9fff")


def answer(question: str, now: Optional[object] = None) -> Optional[str]:
    """回答单纯的时间/日期问题；不是这类问题或不够确定时返回 None。"""
    if not isinstance(question, str):
        return None
    text = question.strip()
    if not text:
        return None
    # Only a whole standalone clock question can reinterpret 选择 as 现在.
    compact=_PUNCT_RE.sub("",text)
    if re.fullmatch(r"(?:小马|请问|你好|麻烦|告诉我)*(?:选择|现再|先在|现咋|现在)(?:是)?(?:几点|幾點|几店|几点钟|几奌|几点几分|几时)(?:了|吗|呀|啊|啦|呢)*",compact):
        text="现在几点"
    elif re.fullmatch(r"(?:小马|请问|你好|麻烦|告诉我)*(?:今天|今田|今夭)(?:是)?(?:几号|几月几号|星期几|周几|几月几日)(?:了|吗|呀|啊|啦|呢)*",compact):
        text=compact.replace("今田","今天").replace("今夭","今天").replace("你好","")
    if _MIXED.search(text):
        return None

    if len(_STRONG_TIME.findall(text)) > 1:
        return None  # 同一句里问了两次时间（如“现在几点，东京几点”），不猜

    resolved = _zone(text)
    if resolved is None:
        return None  # 不支持的海外地点：交回正常流程，不拿北京时间冒充
    zone, explicit_zone = resolved

    wants_time = bool(_TIME_INTENT.search(text))
    wants_date = bool(_DATE_INTENT.search(text))
    wants_weekday = bool(_WEEKDAY_INTENT.search(text))
    if explicit_zone and "时间" in text and not (wants_date or wants_weekday):
        wants_time = True  # “北京时间”“东京时间”本身就是问时间
    if not (wants_time or wants_date or wants_weekday):
        return None

    if _residual(text):
        return None  # 还夹着别的内容，不当作单纯问时间

    # 必须有明确的“现在/今天”等锚点；光说“几点”“星期几”“什么时间”可能是接着
    # 别的话题问某个事件，不能当成本机当前时间。
    now_anchor = bool(_NOW_WORD.search(text))
    today_anchor = bool(_TODAY_WORD.search(text))
    time_anchor = (
        now_anchor
        or explicit_zone
        or bool(re.search(r"(?:报时|(?:几点|几时)(?:钟)?(?:了|啦|呀|啊|呢|嘛))", text))
    )
    date_anchor = now_anchor or today_anchor
    if wants_time and not time_anchor:
        return None
    if (wants_date or wants_weekday) and not date_anchor:
        return None

    offset_minutes, label = zone
    tz = timezone(timedelta(minutes=offset_minutes))
    local = _as_utc(now).astimezone(tz)
    weekday = _WEEKDAYS[local.weekday()]
    if wants_time:
        return f"现在是{label} {local:%Y-%m-%d %H:%M:%S}，{weekday}。"
    return f"{label} {local:%Y-%m-%d}，{weekday}。"
