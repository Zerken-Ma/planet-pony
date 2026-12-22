"""clock_reply 的离线单元测试（不联网、不读配置、不依赖 tzdata）。

运行：python test_clock_reply.py
"""
import unittest
from datetime import datetime, timezone

import clock_reply


NOW = datetime(2026, 12, 18, 15, 18, 40, tzinfo=timezone.utc)
# NOW 对应的北京时间：2026-12-18 23:18:40，星期五
BJ_FULL = "现在是北京时间 2026-12-18 23:18:40，星期五。"
BJ_DATE = "北京时间 2026-12-18，星期五。"
TK_FULL = "现在是东京时间 2026-12-19 00:18:40，星期六。"
TK_DATE = "东京时间 2026-12-19，星期六。"


class TestClockReply(unittest.TestCase):
    def ask(self, question, now=NOW):
        return clock_reply.answer(question, now=now)

    def test_simple_time_questions(self):
        for q in (
            "现在是几点", "现在是几点？", "现在几点了", "现在几点了？",
            "现在什么时间", "现在是什么时间", "现在时间是多少", "现在时间几点",
            "现在是什么时候", "现在是啥时候了", "现在几点钟", "现在几点呀？",
            "几点了", "北京几点", "东京几点", "东京时间", "日本时间",
            "北京时间", "上海时间", "东京时间的几点", "现在北京时间", "北京现在几点", "现在北京时间几点", "现在中国时间几点",
            "上海现在几点", "现在UTC时间", "UTC现在几点",
        ):
            with self.subTest(q=q):
                self.assertRegex(self.ask(q) or "", r"^现在是.+ \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}，星期[一二三四五六日]。$")

    def test_beijing_exact(self):
        for q in ("现在是几点", "现在几点了？", "现在是什么时间", "现在时间是多少"):
            with self.subTest(q=q):
                self.assertEqual(self.ask(q), BJ_FULL)

    def test_date_and_weekday_questions(self):
        for q in (
            "今天几号", "今天是几号？", "今天多少号", "今天几月几号", "今天几月几日",
            "今天日期", "今天是哪一天", "今天阳历几号", "现在是几月几号", "现在几月几号",
        ):
            with self.subTest(q=q):
                self.assertEqual(self.ask(q), BJ_DATE)
        for q in ("今天星期几", "今天是星期几", "今天周几", "今天礼拜几", "今天是什么星期"):
            with self.subTest(q=q):
                self.assertEqual(self.ask(q), BJ_DATE)
        self.assertEqual(self.ask("今天几号星期几"), BJ_DATE)
        self.assertEqual(self.ask("今天几号，现在几点"),
                         "现在是北京时间 2026-12-18 23:18:40，星期五。")

    def test_polite_and_punctuation(self):
        self.assertEqual(self.ask("小马，请问现在几点了？谢谢！"), BJ_FULL)
        self.assertEqual(self.ask("  现在是几点  "), BJ_FULL)
        self.assertEqual(self.ask("现在是几点😊"), BJ_FULL)

    def test_foreign_zones_supported(self):
        self.assertEqual(self.ask("东京现在几点"), TK_FULL)
        self.assertEqual(self.ask("日本现在几点"), TK_FULL)
        self.assertEqual(self.ask("现在东京几点"), TK_FULL)
        self.assertEqual(self.ask("东京时间"), TK_FULL)
        self.assertEqual(self.ask("东京今天几号"), TK_DATE)
        self.assertEqual(self.ask("首尔现在几点"),
                         "现在是首尔时间 2026-12-19 00:18:40，星期六。")
        self.assertEqual(self.ask("印度现在几点"),
                         "现在是印度时间 2026-12-18 20:48:40，星期五。")
        self.assertEqual(self.ask("迪拜现在几点"),
                         "现在是迪拜时间 2026-12-18 19:18:40，星期五。")
        self.assertEqual(self.ask("莫斯科现在几点"),
                         "现在是莫斯科时间 2026-12-18 18:18:40，星期五。")
        self.assertEqual(self.ask("UTC现在几点"),
                         "现在是UTC时间 2026-12-18 15:18:40，星期五。")
        self.assertEqual(self.ask("格林尼治现在几点"),
                         "现在是UTC时间 2026-12-18 15:18:40，星期五。")

    def test_unknown_or_ambiguous_zones_are_not_beijing(self):
        for q in (
            "美国现在几点", "纽约现在几点", "伦敦现在几点", "英国现在几点",
            "加拿大现在几点", "澳大利亚现在几点", "印度尼西亚现在几点",
            "海外现在几点", "国外现在几点", "俄罗斯现在几点",
            "美国时间", "纽约时间", "伦敦时间", "现在几点，东京几点", "现在几点，纽约几点",
            "北京和东京现在几点", "日本和美国现在几点", "北京和东京时间差",
            "北京时区现在几点", "现在几点，时区是什么",
        ):
            with self.subTest(q=q):
                self.assertIsNone(self.ask(q))

    def test_mixed_intent_returns_none(self):
        for q in (
            "现在几点，今天有什么新闻", "今天几点采集", "几点采集",
            "现在几点发布", "现在几点开会", "今天几号开始采集",
            "现在是几点？帮我写文案", "现在是几点，顺便看看账号",
            "现在看板数据几点更新", "今天几号，天气怎么样",
            "今天农历几号", "今天是什么日子", "现在几点钟下课",
            "现在几点可以下班", "现在几点，你帮我查一下账号",
            "今天几号，第几周", "现在几点，几号楼",
            "现在几点，别发新闻", "现在几点，不用联网",
        ):
            with self.subTest(q=q):
                self.assertIsNone(self.ask(q))

    def test_other_non_time_questions(self):
        for q in ("今天吃什么", "你好", "现在怎么样", "看看账号", "最近行情如何",
                  "帮我写一段运营复盘", "", "   ", "现在", "今天", "几点", "星期几",
                  "什么时间", "日期", "几月几号", "哪一天", "东京几号",
                  "昨天晚上几点", "明天几点", "今天周几开始"):
            with self.subTest(q=q):
                self.assertIsNone(self.ask(q))
        self.assertIsNone(clock_reply.answer(None))

    def test_bare_queries_with_clear_anchor(self):
        self.assertEqual(self.ask("几点了"), BJ_FULL)
        self.assertEqual(self.ask("东京几点"), TK_FULL)
        self.assertEqual(self.ask("北京几点"), BJ_FULL)
        self.assertEqual(self.ask("日本时间"), TK_FULL)
        self.assertEqual(self.ask("今天东京几号"), TK_DATE)
        self.assertEqual(self.ask("现在东京几号"), TK_DATE)

    def test_date_changes_at_beijing_midnight(self):
        late = datetime(2026, 12, 18, 16, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(clock_reply.answer("今天几号", now=late),
                         "北京时间 2026-12-19，星期六。")
        self.assertEqual(clock_reply.answer("现在是几点", now=late),
                         "现在是北京时间 2026-12-19 00:00:00，星期六。")

    def test_naive_now_is_beijing_wall_clock(self):
        naive = datetime(2026, 12, 18, 23, 18, 40)
        self.assertEqual(clock_reply.answer("现在是几点", now=naive), BJ_FULL)
        self.assertEqual(clock_reply.answer("今天是星期几", now=naive), BJ_DATE)
        self.assertEqual(clock_reply.answer("今天是星期几", now=naive), BJ_DATE)

    def test_timestamp_now(self):
        stamp = NOW.timestamp()
        self.assertEqual(clock_reply.answer("现在是几点", now=stamp), BJ_FULL)

    def test_invalid_now_type_is_explicit(self):
        with self.assertRaises(TypeError):
            clock_reply.answer("现在是几点", now="2026-12-18")

    def test_no_tzdata_dependency(self):
        # 模块只用固定偏移，不导入 zoneinfo；确保 Windows 无 tzdata 时也可用。
        import inspect
        source = inspect.getsource(clock_reply)
        self.assertNotIn("zoneinfo", source)
        self.assertNotIn("ZoneInfo", source)

    def test_more_supported_variants(self):
        for q in (
            "现在几点了啦", "现在时间是多少啊", "现在什么时候了", "现在啥时候了",
            "现在几月几日", "现在几点钟了？", "现在是什么时间了", "现在星期几",
            "今天是星期几了", "今天日期是多少", "今天是什么日期", "今日几号",
            "本日星期几", "今天几点了", "现在几号", "现在几点，几号了？",
            "请问今天是什么日期", "现在是北京时间的几点",
        ):
            with self.subTest(q=q):
                self.assertIsNotNone(self.ask(q))
        self.assertEqual(self.ask("现在香港几点"),
                         "现在是香港时间 2026-12-18 23:18:40，星期五。")
        self.assertEqual(self.ask("台北现在几点"),
                         "现在是台北时间 2026-12-18 23:18:40，星期五。")
        self.assertEqual(self.ask("新加坡现在几点"),
                         "现在是新加坡时间 2026-12-18 23:18:40，星期五。")
        self.assertEqual(self.ask("马来西亚现在几点"),
                         "现在是吉隆坡时间 2026-12-18 23:18:40，星期五。")
        self.assertEqual(self.ask("泰国现在几点"),
                         "现在是曼谷时间 2026-12-18 22:18:40，星期五。")
        self.assertEqual(self.ask("现在东京时间"),
                         "现在是东京时间 2026-12-19 00:18:40，星期六。")

    def test_more_ambiguous_or_mixed(self):
        for q in (
            "美西现在几点", "美东现在几点", "加州现在几点", "多伦多现在几点",
            "伦敦时间现在几点", "纽约现在时间", "UTC+8现在几点", "东八区现在几点",
            "首尔和东京现在几点", "北京和首尔现在几点",
            "现在几点？先看看数据", "今天几号，我要发视频", "现在几点，热搜有哪些",
            "现在几点，帮我定个明天八点的提醒", "现在几点，帮我写个脚本",
            "现在几点？AI", "今天几点", "现在几点的飞机", "现在几点出发",
            "现在几点到北京", "现在几点能到", "现在几号发工资",
            "现在几点，我在北京", "现在几点，我在东京", "现在几点，今天是18号吗",
            "今天18号吗", "今天是不是18号", "现在两点了吗",
        ):
            with self.subTest(q=q):
                self.assertIsNone(self.ask(q))


if __name__ == "__main__":
    unittest.main()
