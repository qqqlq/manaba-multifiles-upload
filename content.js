(() => {
  "use strict";

  const report = new URL(location.href);
  if (!/^\/ct\/course_\d+_report_\d+$/.test(report.pathname)) return;

  const uploadAction = "action_ReportStudent_submitdone";
  const maxFileSize = 50 * 1024 * 1024;

  function findUploadForm(root, pageUrl) {
    const input = root.querySelector('input[type="file"][name="RptSubmitFile"]');
    const form = input?.form;
    const submitter = form?.querySelector(`input[type="submit"][name="${uploadAction}"]`);
    if (!form || !submitter || input.matches(":disabled") || submitter.matches(":disabled")) {
      return null;
    }
    const action = new URL(form.getAttribute("action") || pageUrl, pageUrl);
    if (action.origin !== report.origin || action.pathname !== report.pathname ||
        form.method !== "post" || form.enctype !== "multipart/form-data") {
      return null;
    }
    return { input, form, submitter, action };
  }

  function attachments(root, pageUrl) {
    const files = new Map();
    const prefix = report.pathname + "_";
    for (const link of root.querySelectorAll(".report-form a[href]")) {
      const name = link.textContent.trim();
      const url = new URL(link.getAttribute("href"), pageUrl);
      if (!name || url.origin !== report.origin || !url.pathname.startsWith(prefix)) continue;
      const match = /^(\d+)\/.+/.exec(url.pathname.slice(prefix.length));
      if (match) files.set(match[1], name.normalize("NFC"));
    }
    return files;
  }

  const initial = findUploadForm(document, report);
  const dropzone = initial?.input.closest(".dropzone");
  if (!dropzone) return;

  const controls = document.createElement("div");
  controls.className = "tsukuba-manaba-batch";

  const picker = document.createElement("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;
  picker.accept = initial.input.accept;

  const choose = document.createElement("button");
  choose.type = "button";
  choose.textContent = "複数ファイルを選択";
  choose.addEventListener("click", () => picker.click());

  const status = document.createElement("div");
  status.setAttribute("role", "status");

  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "添付一覧を更新";
  refresh.hidden = true;
  refresh.addEventListener("click", showAttachmentList);

  controls.append(picker, choose, status, refresh);
  dropzone.after(controls);

  function showAttachmentList() {
    const target = new URL(report.pathname, report);
    target.searchParams.set("action", "submitted");
    location.assign(target);
  }

  picker.addEventListener("change", async () => {
    const files = Array.from(picker.files);
    picker.value = "";
    if (choose.disabled || files.length === 0) return;

    const oversized = files.filter(file => file.size > maxFileSize);
    if (oversized.length) {
      status.textContent = `50 MB を超えるファイルがあります（${oversized.map(file => file.name).join("、")}）。ファイルを選び直してください。`;
      return;
    }

    choose.disabled = true;
    dropzone.inert = true;
    for (const button of initial.form.querySelectorAll('input[type="submit"], input[type="image"], button[type="submit"]')) {
      button.inert = true;
    }
    initial.form.addEventListener("submit", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    let current = initial;
    let known = attachments(document, report);
    let uploaded = 0;
    try {
      for (const file of files) {
        if (!current) throw new Error("添付フォームが見つかりません。");
        status.textContent = `${uploaded + 1} / ${files.length} 件目を添付中（${file.name}）`;

        // Use the latest upload form so each POST carries its current hidden fields.
        const body = new FormData(current.form, current.submitter);
        body.set(current.input.name, file);
        const response = await fetch(current.action, {
          method: "POST",
          body,
          mode: "same-origin",
          credentials: "same-origin",
          signal: AbortSignal.timeout(5 * 60 * 1000)
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const responseUrl = new URL(response.url);
        if (responseUrl.origin !== report.origin || responseUrl.pathname !== report.pathname) {
          throw new Error("レポート画面が返りませんでした。");
        }

        // Parse without inserting the returned HTML or running its scripts.
        const page = document.createElement("template");
        page.innerHTML = await response.text();
        const updated = attachments(page.content, responseUrl);
        const added = [...updated].some(([id, name]) => !known.has(id) && name === file.name.normalize("NFC"));
        if (!added) throw new Error("ファイルが添付一覧に見つかりません。");

        uploaded += 1;
        known = updated;
        if (uploaded < files.length) {
          current = findUploadForm(page.content, responseUrl);
        }
      }
    } catch {
      status.textContent = `${files.length} 件中 ${uploaded} 件の添付を確認しました。${uploaded + 1} 件目（${files[uploaded].name}）で中断しました。添付一覧を更新し、まだ表示されていないファイルを選び直してください。`;
      refresh.hidden = false;
      return;
    }

    status.textContent = `${uploaded} 件の添付を確認しました。添付一覧を表示します。`;
    refresh.hidden = false;
    showAttachmentList();
  });
})();
