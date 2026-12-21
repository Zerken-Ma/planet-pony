"use strict";
const $ = (id) => document.getElementById(id),
  box = $("box"),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const pages = {
  home: "工作概览",
  posts: "内容工作台",
  assets: "素材库",
  calendar: "发布排期",
  experiments: "A/B 复盘",
  ideas: "选题助手",
  data: "数据管理",
};
const stages = {
  idea: "待选题",
  making: "制作中",
  ready: "待排期",
  scheduled: "已排期",
  published: "已发布",
};
const icons = {
  home: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  posts: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h4",
  assets: "M2 6h8l2 2h10v12H2zM4 6V4h6l2 2h8",
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2",
  experiments: "M4 20V9M12 20V4M20 20v-7",
  ideas: "M11 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM19 2v5M16.5 4.5h5",
};
const svg = (k) =>
  `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
let state = { posts: [], assets: [] },
  page = "home",
  query = "",
  filter = "",
  platform = "",
  region = "",
  experiment = "",
  week = 0,
  timer;
function toast(s) {
  clearTimeout(timer);
  $("notice").textContent = s;
  $("notice").hidden = false;
  timer = setTimeout(() => ($("notice").hidden = true), 4500);
}
async function api(url, method = "GET", body) {
  const headers = {
    "X-FrameFlow": document.querySelector("meta[name=token]").content,
  };
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const r = await fetch("/api/" + url, { method, body, headers });
  const data = await r.json().catch(() => ({ error: "服务未返回有效数据" }));
  if (!r.ok || data.error) throw Error(data.error || "请求失败");
  return data;
}
const btn = (act, label, id = "", cls = "") =>
  `<button type="button" data-act="${act}" data-id="${esc(id)}" class="${cls}">${label}</button>`;
const label = (s, v) => `<label>${s}${v}</label>`;
const select = (id, values, val = "", first = "全部") =>
  `<select id="${id}" name="${id}" aria-label="${first || id}">${first ? `<option value="">${first}</option>` : ""}${Object.entries(
    values,
  )
    .map(
      ([k, v]) =>
        `<option value="${esc(k)}" ${k === val ? "selected" : ""}>${esc(v)}</option>`,
    )
    .join("")}</select>`;
const unique = (rows, k) =>
  Object.fromEntries(rows.filter((x) => x[k]).map((x) => [x[k], x[k]]));
const empty = (text, extra = "") => `<div class="empty">${text}${extra}</div>`;
const day = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const fmt = (n) => n.toLocaleString("zh-CN"),
  pct = (n) => (n == null ? "—" : (n * 100).toFixed(2) + "%");
const sum = (rows, k) => rows.reduce((a, b) => a + b[k], 0);
const rate = (rows) =>
  sum(rows, "views") ? sum(rows, "interactions") / sum(rows, "views") : null;
const published = () => state.posts.filter((p) => p.stage === "published");
const time = (p) => p.scheduled.replace("T", " ") || "未定时间";
const sorted = (rows) =>
  [...rows].sort((a, b) => a.scheduled.localeCompare(b.scheduled));
const badge = (p) => `<span class="badge ${p.stage}">${stages[p.stage]}</span>`;
const card = (title, body, more = "") =>
  `<section><div class="line"><h2>${title}</h2>${more}</div>${body}</section>`;
function overview() {
  const rows = published(),
    planned = sorted(state.posts.filter((x) => x.stage === "scheduled"));
  const stats = [
    ["累计播放", fmt(sum(rows, "views"))],
    ["互动率", pct(rate(rows))],
    ["新增粉丝", fmt(sum(rows, "followers"))],
    ["待发布", planned.length],
  ];
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 13 + i);
    const k = day(d);
    return [
      k,
      sum(
        rows.filter((r) => r.scheduled.startsWith(k)),
        "views",
      ),
    ];
  });
  const max = Math.max(1, ...days.map((d) => d[1]));
  const bars = days
    .map(
      ([d, n], i) =>
        `<div class="barcol" title="${d} · ${fmt(n)} 次"><div style="height:${Math.max(1, (100 * n) / max)}%" class="${n === max ? "peak" : ""}"></div><small>${i % 2 === 0 || i === 13 ? d.slice(5).replace("-", "/") : ""}</small></div>`,
    )
    .join("");
  const chart = card(
    "近 14 天发布表现",
    `<p>按发布日期汇总当前播放量</p><div class="bars">${bars}</div>`,
    `<b>${fmt(days.reduce((a, d) => a + d[1], 0))} 次</b>`,
  );
  const counts = Object.entries(stages)
    .map(([k, s]) => {
      const n = state.posts.filter((r) => r.stage === k).length;
      return `<button data-act="stage" data-id="${k}" class="progress"><span>${s}</span><em><i style="width:${(100 * n) / Math.max(1, state.posts.length)}%"></i></em><b>${n}</b></button>`;
    })
    .join("");
  const welcome = state.posts.length
    ? ""
    : `<div class="welcome"><div><h2>把第一个灵感放进工作台</h2><p>从一条选题开始，或先用虚构数据体验排期和复盘。</p></div>${btn("demo", "载入示例", "", "primary")}</div>`;
  return (
    welcome +
    `<div class="stats">${stats.map(([k, n]) => `<section><small>${k}</small><strong>${n}</strong></section>`).join("")}</div><div class="columns">${chart}${card("制作进度", counts, btn("posts", "查看全部 →", "", "link"))}</div>` +
    card(
      "发布队列",
      planned.length
        ? table(planned.slice(0, 5))
        : empty("暂时没有待发布内容", btn("add", "安排一条内容")),
      btn("calendar", "查看排期 →", "", "link"),
    )
  );
}
function table(rows) {
  return `<div class="scroll"><table><thead><tr>${["内容标题", "平台 / 账号", "状态", "发布时间", "播放量", "互动率", ""].map((s) => `<th>${s}</th>`).join("")}</tr></thead><tbody>${rows.map((p) => `<tr><td>${btn("edit", esc(p.title), p.id, "title")}<small>${esc(p.topic || "未分类")} ${p.demo ? " · 示例" : ""}</small></td><td>${esc(p.platform || "—")}<small>${esc(p.account)}</small></td><td>${badge(p)}</td><td>${time(p)}</td><td>${p.stage === "published" ? fmt(p.views) : "—"}</td><td>${p.stage === "published" ? pct(rate([p])) : "—"}</td><td>${btn("edit", "编辑", p.id, "link")}</td></tr>`).join("")}</tbody></table></div>`;
}
function toolbar(options = "") {
  return `<div class="toolbar"><input id="query" aria-label="搜索" type="search" placeholder="搜索标题、账号或标签" value="${esc(query)}">${options}</div><div id="results"></div>`;
}
function results() {
  const match = (s) => s.toLowerCase().includes(query.trim().toLowerCase());
  if (page === "posts") {
    const rows = state.posts.filter(
      (p) =>
        (!filter || p.stage === filter) &&
        (!platform || p.platform === platform) &&
        match(
          [p.title, p.topic, p.account, p.owner, p.region, p.caption].join(" "),
        ),
    );
    $("results").innerHTML = card(
      `内容列表 · ${rows.length}`,
      rows.length
        ? table(rows)
        : empty("没有匹配的内容", btn("add", "新建内容")),
    );
  } else if (page === "assets") {
    const rows = state.assets.filter((a) =>
      match(
        a.name +
          " " +
          state.posts
            .filter((p) => p.asset === a.id)
            .map((p) => [p.title, p.topic, p.account].join(" "))
            .join(" "),
      ),
    );
    $("results").innerHTML = rows.length
      ? `<div class="grid">${rows.map((a) => `<section class="asset">${preview(a)}<h3>${esc(a.name)}</h3><p>${(a.bytes / 1048576).toFixed(2)} MB · ${a.source ? "优化副本" : "原始素材"}</p><div class="actions">${btn("use", "用于内容", a.id)}${a.kind === "video" ? btn("enhance", "视频轻微优化", a.id) : ""}<a href="/api/assets/${a.id}?download">下载</a>${btn("drop", "删除", a.id, "danger")}</div></section>`).join("")}</div>`
      : empty("没有匹配的素材。可导入原创图片或视频。");
  }
}
function preview(a) {
  const src = "/api/assets/" + a.id;
  return a.kind === "image"
    ? `<img loading="lazy" src="${src}" alt="${esc(a.name)}">`
    : `<video controls preload="metadata" src="${src}"></video>`;
}
function calendar() {
  let start = new Date();
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + week * 7);
  const days = Array.from({ length: 7 }, (_, i) => {
    let d = new Date(start);
    d.setDate(d.getDate() + i);
    return day(d);
  });
  return (
    card(
      `${days[0]} 至 ${days[6]}`,
      days
        .map((d, i) => {
          const rows = sorted(
            state.posts.filter((p) => p.scheduled.startsWith(d)),
          );
          return `<div class="day ${d === day(new Date()) ? "today" : ""}"><b>周${"一二三四五六日"[i]}　${d.slice(5)}</b><div>${rows.map((p) => btn("edit", `${p.scheduled.slice(11)}　${esc(p.title)}　${esc(p.platform)}　${badge(p)}`, p.id, "slot")).join("") || "<small>暂无安排</small>"}</div>${btn("plan", "＋ 排期", d, "link")}</div>`;
        })
        .join(""),
      `<div class="actions">${btn("prev", "上周")}${btn("now", "本周")}${btn("next", "下周")}</div>`,
    ) +
    `<p>时间按工作区约定的当地时间填写。排期用于提醒，由你核对账号、文案和素材后手动发布。</p>`
  );
}
function experiments() {
  const rows = published().filter((r) => r.experiment);
  const groups = unique(rows, "experiment");
  if (!Object.keys(groups).includes(experiment))
    experiment = Object.keys(groups)[0] || "";
  if (!experiment)
    return empty(
      "在已发布内容中填写同一实验名，分别标记 A、B 组即可对比。",
      btn("add", "新建内容"),
    );
  const chosen = rows.filter(
    (r) =>
      r.experiment === experiment &&
      (!platform || r.platform === platform) &&
      (!region || r.region === region),
  );
  const toolbar = `<div class="toolbar">${select("experiment", groups, experiment, "")}${select("platform", unique(rows, "platform"), platform, "全部平台")}${select("region", unique(rows, "region"), region, "全部地区")}</div>`;
  const sets = ["A", "B"].map((v) =>
    chosen.filter((r) => r.variant === v && r.views > 0),
  );
  function report(group, i) {
    const avg = sum(group, "views") / group.length,
      cv =
        group.length > 1
          ? Math.sqrt(
              group.reduce((a, r) => a + (r.views - avg) ** 2, 0) /
                (group.length - 1),
            ) / avg
          : null;
    return card(
      `${"AB"[i]} 组`,
      `<strong>${pct(rate(group))}</strong><p>加权互动率</p><hr>${[
        ["有效内容", group.length],
        ["平均播放", group.length ? fmt(Math.round(avg)) : "—"],
        ["播放变异系数", pct(cv)],
        ["新增粉丝", fmt(sum(group, "followers"))],
      ]
        .map(
          ([k, v]) => `<div class="metric"><span>${k}</span><b>${v}</b></div>`,
        )
        .join("")}`,
    );
  }
  const gap = rate(sets[1]) - rate(sets[0]);
  const insight = sets.every((g) => g.length >= 3)
    ? `B 组互动率较 A 组${gap === 0 ? "持平" : (gap > 0 ? "高" : "低") + Math.abs(gap * 100).toFixed(2) + " 个百分点"}。结合播放波动，安排下一轮同条件验证。`
    : "至少各录入 3 条有播放量的内容，再做方向判断。";
  return (
    toolbar +
    `<div class="duo">${sets.map(report).join("")}</div>` +
    card(
      "观察与限制",
      `<h3>${insight}</h3><p>互动率 = 总互动量 ÷ 总播放量。播放变异系数 = 样本标准差 ÷ 平均播放量，越低越稳定。仅统计已发布且播放量大于零的内容。本页为描述性对比，无法证明因果关系。</p>`,
    ) +
    card("已发布记录", table(chosen))
  );
}
function ideas() {
  const rows = published().filter((r) => r.topic && r.views > 0);
  const ranks = Object.keys(unique(rows, "topic"))
    .map((k) => {
      const items = rows.filter((r) => r.topic === k);
      return { k, count: items.length, rate: rate(items) };
    })
    .sort((a, b) => b.rate - a.rate);
  return (
    card(
      "题材表现",
      `<p>按已发布内容的加权互动率排序。样本少于 3 条的题材优先补充样本。</p>` +
        (ranks.length
          ? ranks
              .map(
                (r) =>
                  `<div class="metric"><b>${esc(r.k)}</b><span>${r.count} 条 · ${pct(r.rate)}</span>${btn("suggest", r.count < 3 ? "补充样本" : "策划新角度", r.k)}</div>`,
              )
              .join("")
          : empty("记录已发布内容的题材、播放量与互动量后即可查看。")),
    ) +
    card(
      "本地 AI 选题",
      state.model
        ? `<p>使用本机模型 ${esc(state.model)}。仅提交方向和最近修改的 40 条已发布内容的题材、平台、地区、播放与互动量。请自行核实建议。</p><textarea aria-label="创作方向" maxlength="300" id="brief" placeholder="例如，为首次独自旅行的观众策划一组短片"></textarea>${btn("generate", "生成选题", "", "primary")}<div id="answer"></div>`
        : `<p>未接入模型。安装 Ollama 并准备本地模型后，将环境变量 FRAMEFLOW_MODEL 设为模型名，重启服务即可。上方分析可离线使用。</p>`,
    )
  );
}
function dataPage() {
  return (
    card(
      "内容数据",
      `<p>导出表头作为模板，填写后以 UTF-8 CSV 导入。按平台、账号、标题与时间跳过已有记录。素材文件不随表格导出。</p><div class="actions"><a class="btn" href="/api/export">导出 CSV</a>${btn("import", "导入 CSV")}</div>`,
    ) +
    card(
      "工作区",
      `<p>${state.posts.length} 条内容 · ${state.assets.length} 份素材 · ${state.media ? "视频工具已就绪" : "未检测到 FFmpeg 或 ffprobe"}</p><p>数据保存在本机。备份时请关闭应用，再复制整个工作区目录。多人协作请按 README 配置受信任的本地连接。</p>${!state.posts.length ? btn("demo", "载入示例") : state.posts.some((r) => r.demo) ? btn("clear", "清除示例", "", "danger") : ""}`,
    ) +
    card(
      "FrameFlow 1.0",
      `<p>产品持续迭代中，不定期发布功能更新与问题修复。</p><p>仅限原创或已获授权的素材。拒绝将本工具用于视频搬运、侵权转载或规避平台审核。</p>`,
    )
  );
}
function draw() {
  $("title").textContent = pages[page];
  document.title = pages[page] + " · FrameFlow";
  $("date").textContent = new Date().toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
  $("nav").innerHTML = Object.keys(icons)
    .map((k) => btn(k, svg(k) + pages[k], "", page === k ? "active" : ""))
    .join("");
  $("sample").innerHTML = state.posts.some((r) => r.demo)
    ? `<div class="banner">含虚构示例数据 · 请勿用于业务统计 ${btn("clear", "清除示例", "", "link")}</div>`
    : "";
  const views = {
    home: overview,
    posts: () =>
      toolbar(
        select("filter", stages, filter, "全部阶段") +
          select(
            "platform",
            unique(state.posts, "platform"),
            platform,
            "全部平台",
          ),
      ),
    assets: () => toolbar(btn("upload", "导入素材", "", "primary")),
    calendar,
    experiments,
    ideas,
    data: dataPage,
  };
  $("content").innerHTML = views[page]();
  results();
}
async function refresh() {
  state = await api("state");
  draw();
}
function go(k) {
  page = k;
  query = filter = region = platform = "";
  draw();
  window.scrollTo(0, 0);
}
function modal(title, body, action, submit, extra = "") {
  box.innerHTML = `<form id="form"><div class="line"><h2 id="heading">${title}</h2>${btn("close", "关闭", "", "link")}</div>${body}<p id="error" role="alert"></p><footer>${extra}<button class="primary" type="submit">${action}</button></footer></form>`;
  box.showModal();
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      b = form.querySelector("button[type=submit]");
    if (b.disabled) return;
    const original = b.textContent;
    b.disabled = true;
    b.textContent = "正在处理…";
    $("error").textContent = "";
    try {
      const msg = await submit(new FormData(form));
      box.close();
      await refresh();
      toast(msg || "已保存");
    } catch (err) {
      if (box.open) $("error").textContent = err.message;
      else toast(err.message);
    } finally {
      b.disabled = false;
      b.textContent = original;
    }
  };
}
function editor(p = {}) {
  const field = (k, s, n, attrs = "") =>
    label(
      s,
      `<input name="${k}" maxlength="${n}" value="${esc(p[k])}" ${attrs}>`,
    );
  const metric = (k, s) =>
    field(k, s, 12, 'type="number" min="0" step="1" max="999999999999"');
  const assets = Object.fromEntries(state.assets.map((a) => [a.id, a.name]));
  modal(
    p.id ? "编辑内容" : "新建内容",
    `${field("title", "内容标题 *", 120, "required autofocus")}
 <div class="pair">${field("topic", "题材标签", 50)}${field("owner", "负责人", 40)}
 ${label("制作阶段", select("stage", stages, p.stage || "idea", ""))}${field("scheduled", "发布时间", 16, 'type="datetime-local"')}
 ${field("platform", "目标平台", 32, 'list="platforms"')}<datalist id="platforms"><option>YouTube</option><option>TikTok</option><option>Instagram</option><option>X</option></datalist>${field("account", "账号昵称", 60)}
 ${field("region", "目标地区", 40)}${label("关联素材", select("asset", assets, p.asset, "暂不关联"))}</div>
 <div id="attachment"></div>
 ${label("文案 / 创作备注", `<textarea name="caption" id="caption" maxlength="4000">${esc(p.caption)}</textarea>`)}
 ${btn("copy", "复制文案", "", "link")}
 <details ${p.stage === "published" || p.experiment ? "open" : ""}><summary>效果数据与 A/B 实验</summary>
 <div class="pair">${field("experiment", "实验名称", 64)}${label("分组", select("variant", { A: "A 组", B: "B 组" }, p.variant, "未分组"))}</div>
 <div class="three">${metric("views", "播放量")}${metric("interactions", "互动量")}${metric("followers", "新增粉丝")}</div></details>
 <p>排期和已发布记录需填写平台、账号与时间。请手动完成平台发布。</p>`,
    "保存内容",
    async (fd) => {
      let row = Object.fromEntries(fd);
      for (const k of ["views", "interactions", "followers"])
        row[k] = row[k] || "0";
      await api("posts" + (p.id ? "/" + p.id : ""), p.id ? "PUT" : "POST", {
        ...row,
        rev: p.rev,
      });
      if (page === "home" || page === "assets" || page === "ideas") go("posts");
      query = filter = platform = "";
    },
    p.id ? btn("remove", "删除内容", p.id, "danger") : "",
  );
  $("asset").onchange = () => {
    const a = state.assets.find((x) => x.id === $("asset").value);
    $("attachment").innerHTML = a
      ? `<a href="/api/assets/${a.id}?download">下载关联素材</a>`
      : "";
  };
  $("asset").onchange();
  $("stage").onchange = () => {
    if ($("stage").value === "published")
      box.querySelector("details").open = true;
  };
}
const rights = `<p>拒绝将本工具用于视频搬运、侵权转载或规避平台审核。</p><label class="agree"><input type="checkbox" required name="rights" value="yes">我确认素材为本人原创或已获得相应使用授权</label>`;
async function perform(action, id) {
  if (Object.hasOwn(pages, action)) {
    go(action);
    return;
  }
  const p = state.posts.find((r) => r.id === id);
  switch (action) {
    case "edit":
      editor(p);
      break;
    case "add":
      editor();
      break;
    case "stage":
      go("posts");
      filter = id;
      draw();
      break;
    case "plan":
      editor({ stage: "scheduled", scheduled: id + "T18:00" });
      break;
    case "use":
      editor({ asset: id, stage: "making" });
      break;
    case "suggest":
      editor({
        topic: id,
        title: id + " · 新角度",
        caption:
          "保留相同平台和目标人群，只改变开场方式。对比两组互动率和播放波动。",
      });
      break;
    case "prev":
    case "now":
    case "next":
      week = action === "now" ? 0 : week + (action === "prev" ? -1 : 1);
      draw();
      break;
    case "demo":
      await api("sample", "POST");
      page = "home";
      await refresh();
      break;
    case "clear":
      if (
        confirm("清除所有示例内容及对它们的编辑？你新建的内容和素材将被保留。")
      ) {
        await api("sample", "DELETE");
        await refresh();
      }
      break;
    case "close":
      box.close();
      break;
    case "copy":
      await navigator.clipboard.writeText($("caption").value);
      $("error").textContent = "已复制文案";
      break;
    case "remove":
      if (confirm("永久删除这条内容记录？关联的素材将保留。")) {
        await api("posts/" + id, "DELETE", { rev: p.rev });
        box.close();
        await refresh();
      }
      break;
    case "upload":
      modal(
        "导入素材",
        `<p>支持 MP4、MOV、WebM、JPEG、PNG、WebP。视频最长 30 分钟，单次请求上限 512 MB。</p><input type="file" name="file" required accept=".mp4,.mov,.webm,.png,.webp,.jpg,.jpeg">${rights}`,
        "保存到素材库",
        async (fd) => {
          await api("assets", "POST", fd);
          query = "";
          return "素材已入库";
        },
      );
      break;
    case "import":
      modal(
        "导入内容",
        `<p>仅追加新记录。请使用本工作区导出的 CSV 表头，最多 2000 行、2 MB。导入失败时整批回滚。</p><input type="file" required name="file" accept=".csv">`,
        "确认导入",
        async (fd) => {
          const r = await api("import", "POST", fd);
          return `新增 ${r.count} 条，跳过 ${r.skipped} 条`;
        },
      );
      break;
    case "drop":
      if (confirm("永久删除此素材文件？")) {
        await api("assets/" + id, "DELETE");
        await refresh();
      }
      break;
    case "enhance":
      modal(
        "视频轻微优化",
        `${preview(state.assets.find((a) => a.id === id))}<p>保留原片，另存为 MP4。处理期间请勿关闭页面。</p>${label("画面调整", select("preset", { light: "轻微提亮", color: "自然增色", clean: "轻度降噪" }, "light", ""))}${rights}`,
        "生成优化副本",
        async (fd) => {
          await api("assets/" + id + "/optimize", "POST", {
            preset: fd.get("preset"),
            rights: fd.get("rights") === "yes",
          });
          query = "";
          return "新副本已入库";
        },
      );
      break;
    case "generate": {
      const answer = $("answer");
      answer.textContent = "正在分析…";
      try {
        const r = await api("ideas", "POST", { brief: $("brief").value });
        answer.textContent = r.text;
        answer.insertAdjacentHTML("beforeend", btn("draft", "转为内容草稿"));
      } catch (e) {
        answer.textContent = e.message;
      }
      break;
    }
    case "draft":
      editor({
        title: $("brief").value.slice(0, 120),
        caption: $("answer").firstChild.textContent.slice(0, 4000),
      });
      break;
  }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  if (box.open && box.querySelector("button[type=submit]")?.disabled) return;
  b.disabled = true;
  try {
    await perform(b.dataset.act, b.dataset.id);
  } catch (e) {
    if (box.open) $("error").textContent = e.message;
    else toast(e.message);
  } finally {
    b.disabled = false;
  }
});
box.addEventListener("cancel", (e) => {
  if (box.querySelector("button[type=submit]")?.disabled) e.preventDefault();
});
$("content").addEventListener("input", (e) => {
  if (e.target.id === "query") {
    query = e.target.value;
    results();
  }
});
$("content").addEventListener("change", (e) => {
  const { id, value } = e.target;
  if (id === "filter") filter = value;
  else if (id === "platform") platform = value;
  else if (id === "region") region = value;
  else if (id === "experiment") experiment = value;
  else return;
  if (page === "experiments") draw();
  else results();
});
refresh().catch((e) => {
  $("content").textContent = "无法载入工作区，请刷新页面。" + e.message;
});
