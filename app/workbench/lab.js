"use strict";
const ponyLab = (() => {
  const names = {
    tiktok: "TikTok",
    instagram: "Instagram",
    youtube: "YouTube",
    x: "X",
  };
  const call = (action, extra = {}) => workAPI("lab", { ...extra, action });
  const button = (action, label, id = "", css = "btn light") =>
    `<button type="button" class="${css}" data-experiment-action="${action}" data-key="${esc(id)}">${esc(label)}</button>`;
  const choices = (arr, val, none = "全部") =>
    options([["", none], ...arr.map((v) => [v, v])], val);
  const num = (x) => (x == null ? "—" : Math.round(x).toLocaleString("zh-CN"));
  const percent = (x) => (x == null ? "—" : (x * 100).toFixed(2) + "%");
  const unique = (arr, key) =>
    Array.from(new Set(arr.map((v) => v[key]).filter(Boolean)));
  const details = (k, val) =>
    `<div><small>${k}</small><strong>${val}</strong></div>`;
  let state = { items: [], works: [], finished: [], library: [] },
    filter = {},
    seq = 0,
    currentUser = null,
    shareList = null;
  function find(id) {
    const item = state.items.find((r) => r.id === id);
    if (!item) throw Error("内容已变更，请刷新");
    return item;
  }
  const field = (title, body) => `<label>${title}${body}</label>`;
  function edit(row = {}) {
    const form = document.createElement("dialog");
    form.className = "ponyDialog";
    const input = (k, label, n, attrs = "") =>
      field(
        label,
        `<input name="${k}" value="${esc(row[k] ?? "")}" maxlength="${n}" ${attrs}>`,
      );
    const metric = (k, label) =>
      input(k, label, 12, 'type="number" step="1" min="0" max="999999999999"');
    const userAccounts = W.me.people.filter((r) => !r.archived);
    const fromWorks = state.works.map((v, i) => [
      String(i),
      names[v.platform] +
        " · " +
        v.account +
        " · " +
        v.title.slice(0, 36) +
        " · " +
        num(v.views) +
        " 播放",
    ]);
    const allAssets = state.library.map((a) => [a.id, a.title]);
    const allExperiments = unique(state.items, "experiment");
    form.innerHTML = `<form class="ponyEditor"><div class="pbar"><h2>${row.id ? "编辑内容" : W.page === "lab" ? "新增实验样本" : "新建发布计划"}</h2>${button("closeForm", "关闭", "", "minor")}</div>
 <div class="ponyForm">
 ${field("从采集记录带入", `<select id="pwWork">${options([["", "手动填写或选择已采集作品"], ...fromWorks], "")}</select>`)}
 ${field("从已登记账号选择", `<select id="pwHandle">${options([["", "手动填写或选择账号"], ...userAccounts.map((a, i) => [String(i), names[a.platform] + " · " + a.handle])], "")}</select>`)}
 <small id="pwOrigin" class="wide">${row.reference ? "已关联采集快照。编辑数值不会改写原记录。" : "带入最近 300 条可见作品的播放快照，其余数据可按统一观察周期填写。"}</small>
 ${input("title", "作品标题 *", 128, "required")}
 ${field("平台", `<select name="platform">${options(Object.entries(names), row.platform || "tiktok")}</select>`)}
 ${input("account", "账号", 100)}${input("region", "地区", 48)}
 ${input("subject", "题材", 64)}${input("angle", "方案特点", 100, 'placeholder="例如，先给结论"')}
 ${input("experiment", "实验名称", 80, 'list="pwGroups"')}<datalist id="pwGroups">${allExperiments.map((v) => `<option value="${esc(v)}"></option>`).join("")}</datalist>
 ${field("实验分组", `<select name="variant">${choices(["A", "B"], row.variant, "不分组")}</select>`)}
 ${field(
   "发布状态",
   `<select name="status">${options(
     ["草稿", "待发布", "已发布"].map((s) => [s, s]),
     row.status || (W.page === "lab" ? "已发布" : "草稿"),
   )}</select>`,
 )}
 ${input("scheduled", "发布时间（北京时间）", 16, 'type="datetime-local"')}
 ${metric("views", "播放量")}${metric("interactions", "总互动量")}
 ${field("关联授权素材", `<select name="material">${options([["", "暂不关联"], ...allAssets], row.material)}</select>`)}
 ${metric("followers", "新增粉丝")}
 <label class="wide">文案与标签<textarea name="caption" rows="3" maxlength="3000">${esc(row.caption)}</textarea></label>
 <p class="wide" role="alert"></p></div><div class="pbar"><small>未知指标请留空。填写排期不会自动发布。</small><button type="submit" class="btn primary">保存内容</button></div></form>`;
    document.body.append(form);
    const f = form.querySelector("form"),
      el = (k) => f.elements.namedItem(k);
    let ref = row.reference || "";
    const fill = (item, fields) => {
      for (const k of fields) el(k).value = item[k] ?? "";
    };
    $("pwWork").onchange = (e) => {
      if (!e.target.value) {
        ref = "";
        $("pwOrigin").textContent = "已取消关联，表单数值保留。";
        return;
      }
      const w = state.works[Number(e.target.value)];
      fill(w, ["title", "platform", "account", "subject", "views", "status"]);
      ref = w.reference;
      $("pwOrigin").textContent = "播放快照 · " + w.observed;
    };
    $("pwHandle").onchange = (e) => {
      if (!e.target.value) return;
      const a = userAccounts[Number(e.target.value)];
      fill({ ...a, account: a.handle }, ["platform", "account", "subject"]);
      ref = "";
      $("pwOrigin").textContent = "已选账号，手动填写作品指标。";
    };
    for (const k of ["platform", "account"])
      el(k).oninput = () => {
        ref = "";
        $("pwOrigin").textContent = "账号变更，已取消作品快照关联。";
      };
    el("material").onchange = () => {
      const a = state.library.find((r) => r.id === el("material").value);
      if (a) {
        if (!el("title").value) el("title").value = a.title;
        if (!el("subject").value) el("subject").value = a.subject;
      }
    };
    form.querySelector('[data-experiment-action="closeForm"]').onclick = () => form.close();
    form.onclose = () => form.remove();
    form.showModal();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = f.querySelector("[type=submit]");
      if (b.disabled) return;
      b.disabled = true;
      try {
        const item = { ...Object.fromEntries(new FormData(f)), reference: ref };
        if (W.page === "lab" && (!item.experiment.trim() || !item.variant))
          throw Error("请填写实验名称并选择 A 或 B 组。");
        await call("save", { item, id: row.id || "", revision: row.revision });
        form.close();
        filter = { experiment: item.experiment };
        await open(W.page);
        flash("已保存到本机工作区");
      } catch (e) {
        if (form.open) f.querySelector("[role=alert]").textContent = e.message;
        else flash(e.message);
      } finally {
        b.disabled = false;
      }
    };
  }
  function list(rows, isLab) {
    if (!rows.length)
      return `<div class="ponyEmpty">${isLab ? "没有匹配的样本，试试调整筛选条件。" : "选择已通过审片的成片，或关联素材库中的视频，填写目标账号与文案。"}</div>`;
    return `<div class="ponyTable"><table><thead><tr><th>${isLab ? "分组" : "状态"}</th><th>作品与题材</th><th>平台与账号</th><th>${isLab ? "播放 / 互动率" : "发布时间"}</th><th>操作</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(isLab ? r.variant : r.status)}</b></td><td>${esc(r.title)}<small>${esc([r.subject, r.angle].filter(Boolean).join(" · "))}</small></td><td>${esc(names[r.platform])} · ${esc(r.account || "未指定")}<small>${esc(r.region)}</small></td><td>${isLab ? num(r.views) + " / " + percent(r.views && r.interactions != null ? r.interactions / r.views : null) : esc(r.scheduled.replace("T", " ") || "未排期")}</td><td><div class="ponyActions">${button("edit", "编辑", r.id, "minor")}${!isLab && r.caption ? button("copy", "复制文案", r.id, "minor") : ""}${!isLab && r.material ? button("preview", "取片", r.id, "minor") + (state.shared ? button("share", "共享", r.id, "minor") : "") : ""}${button("remove", "删除", r.id, "minor")}</div></td></tr>`).join("")}</tbody></table></div>`;
  }
  function picker(name, label, rows) {
    const values = unique(rows, name);
    if (!values.includes(filter[name])) filter[name] = "";
    return `<label>${label}<select data-filter="${name}">${options([["", "全部"], ...values.map((k) => [k, name === "platform" ? names[k] : k])], filter[name])}</select></label>`;
  }
  const renderStats = (g, r, rows) => {
    const angles = unique(rows.filter(x => x.variant === g && x.status === "已发布" && x.views != null), "angle");
    const label = angles.slice(0, 2).join("、") + (angles.length > 2 ? " 等" : "");
    return `<section class="ponyStat"><div class="pbar"><h2>${g} 组${label ? " · " + esc(label.slice(0, 30)) : ""}</h2><span>${r.n} 条有效播放样本</span></div><div class="ponyNumbers">${details("互动率", percent(r.rate))}${details("平均播放", num(r.mean))}${details("播放中位数", num(r.median))}${details("播放变异系数", percent(r.cv))}</div><small>有完整互动数据 · ${r.paired} 条</small></section>`;
  };
  async function lab() {
    const experiments = unique(state.items, "experiment"),
      part = $("ponyBody");
    if (!experiments.length) {
      part.innerHTML = `<div class="ponyCard"><h2>先确定这次要比较的一个变量</h2><p>例如在同一平台和地区，比较「人物开场」和「环境开场」。两组使用相同实验名，并尽量保持观察时长和其他条件一致。</p>${button("new", "录入第一条样本", "", "btn primary")}<p>已找到 ${state.works.length} 条可选采集快照。也可直接录入已发布作品。</p></div>`;
      return;
    }
    if (!experiments.includes(filter.experiment))
      filter.experiment = experiments[0];
    const scoped = state.items.filter(
      (r) => r.experiment === filter.experiment,
    );
    const fields = ["platform", "region", "subject"];
    part.innerHTML = `<section class="ponyCard ponyFilter"><label>实验名称<select data-filter="experiment">${options(
      experiments.map((k) => [k, k]),
      filter.experiment,
    )}</select></label>${picker("platform", "平台", scoped)}${picker("region", "地区", scoped)}${picker("subject", "题材", scoped)}</section><div id="ponyStats">正在核对样本…</div>`;
    const rows = scoped.filter((r) =>
      fields.every((k) => !filter[k] || r[k] === filter[k]),
    );
    const node = $("ponyStats"),
      r = await call("compare", filter);
    if (!node.isConnected) return;
    const a = r.overall;
    node.innerHTML = `<div class="ponyPair">${renderStats("A", a.A, rows)}${renderStats("B", a.B, rows)}</div>
 <section class="ponyCard"><div class="pbar"><h2>样本解读</h2>${button("brief", "交给小马分析")}</div><p>${esc(a.notes.join(""))}</p>
 ${r.breakdown.length > 1 ? `<div class="ponyBreak">${r.breakdown.map((b) => `<p><b>${esc(names[b.platform])} · ${esc(b.region || "未标地区")}</b>　A ${percent(b.A.rate)} / B ${percent(b.B.rate)}　${esc(b.notes.join(""))}</p>`).join("")}</div>` : ""}
 <small>仅统计已发布内容。互动率按有完整互动数据的总互动量 ÷ 总播放量计算。变异系数为播放量样本标准差 ÷ 均值，越小越稳定。结果用于选题复盘，不代表因果或显著性。</small></section>
 <section class="ponyCard"><h2>样本明细 · ${rows.length}</h2>${list(rows, true)}</section>`;
  }
  function release() {
    const target = $("ponyBody"),
      rows = state.items;
    const movies = state.finished
      .map(
        (r) =>
          `<div class="pbar"><span>${esc(r.title)}</span>${button("archive", "归档并新建排期", r.id)}</div>`,
      )
      .join("");
    const packets = shareList
      ?.map(
        (r) =>
          `<div class="pbar"><span>${esc(r.title)} · ${esc(names[r.platform])} · ${esc(r.account)}</span>${button("receive", "导入草稿", r.id)}</div>`,
      )
      .join("");
    target.innerHTML = `<section class="ponyCard"><div class="pbar"><h2>审片通过 · ${state.finished.length}</h2>${button("studio", "精细化制作 →", "", "minor")}</div>${movies || "<p>最新版本在「精细化制作」审片通过后可直接归档。也可新建计划，从授权素材中选片。</p>"}</section>
 <section class="ponyCard"><div class="pbar"><h2>共享素材仓</h2>${state.shared ? button("browse", "读取共享目录") : ""}</div>${state.shared ? `<p>仅在确认共享时写入所选成片与发布信息。只从可信团队目录导入。</p>${packets || (shareList ? "暂时没有可用成片。" : "")}` : "<p>默认仅本机使用。如需跨电脑取片，将 PONY_SHARED_DIR 设置为已有权限的团队共享文件夹并重启。不会自动上传。</p>"}</section>
 <section class="ponyCard"><div class="pbar"><h2>内容排期</h2>${button("materials", "素材库 →", "", "minor")}</div>
 <div class="ponyFilter">${picker("platform", "平台", rows)}${picker("account", "账号", rows)}${picker("status", "状态", rows)}</div>
 ${list(
   rows
     .filter((r) =>
       ["platform", "account", "status"].every(
         (k) => !filter[k] || r[k] === filter[k],
       ),
     )
     .sort((a, b) => (a.scheduled || "z").localeCompare(b.scheduled || "z")),
   false,
 )}</section>`;
  }
  async function open(k) {
    const turn = ++seq;
    if (!["release", "lab"].includes(k)) return;
    if (currentUser !== W.me.user.id) {
      filter = {};
      shareList = null;
      currentUser = W.me.user.id;
    }
    const incoming = await call("list");
    if (W.page !== k || seq !== turn) return;
    state = incoming;
    const testing = k === "lab";
    $("page").innerHTML =
      panelTitle(
        testing ? "A/B 实验室" : "发布协作",
        testing
          ? "按题材、平台与地区复盘作品表现。"
          : "成片归档、共享取片与发布准备。核对后请手动发布。",
        button("refresh", "刷新") +
          button(
            "new",
            testing ? "＋ 新增样本" : "＋ 新建计划",
            "",
            "btn primary",
          ),
      ) + '<div id="ponyBody"></div>';
    if (testing) await lab();
    else release();
  }
  async function act(k, id) {
    switch (k) {
      case "new":
        edit(W.page === "lab" ? { experiment: filter.experiment || "" } : {});
        return;
      case "edit":
        edit(find(id));
        return;
      case "studio":
      case "materials":
        return gotoPage(k);
      case "refresh":
        return open(W.page);
      case "copy":
        await navigator.clipboard.writeText(find(id).caption);
        flash("已复制文案");
        return;
      case "brief": {
        const field = $("ask");
        if (field.value.trim() && !confirm("将当前输入框的草稿替换为实验摘要？")) return;
        const context = [filter.experiment,filter.platform,filter.region,filter.subject].filter(Boolean).join(" · ");
        const notes = $("ponyStats").innerText.split("样本明细")[0].replace("交给小马分析","");
        field.value = ("请基于下列 A/B 样本，按平台与地区解释表现稳定性、潜在混杂因素，并给出下一轮只改变一个变量的选题计划。不能将相关性视为因果。\n" + context + "\n" + notes).slice(0,1750);
        if ($("restore")?.getClientRects().length) $("restore").click();
        field.dispatchEvent(new Event("input",{bubbles:true}));
        field.focus();
        flash("摘要已放入小马输入框，请核对后手动发送。");
        return;
      }
      case "remove":
        if (!confirm("删除该记录？原始作品、素材和已共享的文件将保留。"))
          return;
        await call("remove", { id, revision: find(id).revision });
        break;
      case "preview": {
        const r = await crAPI("preview", { id: find(id).material });
        popup(
          "pony",
          "核对成片",
          `<video controls class="ponyVideo" src="${esc(r.url)}"></video><p>${esc(find(id).caption)}</p><a class="btn light" href="${esc(r.url)}" download>下载成片</a>`,
        );
        return;
      }
      case "archive": {
        if (
          !confirm(
            "已确认拥有该成片的使用授权，归档至本人素材库并创建发布草稿？",
          )
        )
          return;
        const r = await call("archive", { id, rights: true }),
          item = state.finished.find((x) => String(x.id) === id);
        await open("release");
        edit({ title: item.title, caption: item.caption, material: r.id });
        return;
      }
      case "share":
        if (
          !confirm(
            "确认有权共享此视频？将成片、文案、标题、题材、地区、平台、账号昵称和排期写入团队目录，目录内成员均可查看。",
          )
        )
          return;
        await call("share", { id, revision: find(id).revision, rights: true });
        flash("已写入共享素材仓");
        return;
      case "browse":
        shareList = await call("browse");
        if (W.page === "release") release();
        return;
      case "receive":
        if (
          !confirm(
            "确认来自可信来源，且本人有权使用该视频？导入后请核对文案和账号。",
          )
        )
          return;
        await call("receive", { id, rights: true });
        filter = {};
        flash("已导入为草稿");
        break;
      default:
        return;
    }
    return open(W.page);
  }
  document.addEventListener("click", async (event) => {
    const b = event.target.closest("[data-experiment-action]");
    if (!b || b.disabled || b.dataset.experimentAction === "closeForm") return;
    b.disabled = true;
    try {
      await act(b.dataset.experimentAction, b.dataset.key);
    } catch (e) {
      flash(e.message);
    } finally {
      b.disabled = false;
    }
  });
  document.addEventListener("change", (e) => {
    if (!e.target.closest("#ponyBody [data-filter]")) return;
    const key = e.target.dataset.filter;
    if (key === "experiment") filter = {};
    filter[key] = e.target.value;
    if (W.page === "lab") lab().catch((e) => flash(e.message));
    else release();
  });
  return { open };
})();
