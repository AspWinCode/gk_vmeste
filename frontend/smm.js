(function () {
  var esc = window.escHtml; // общий хелпер, см. util.js
  var author = new URLSearchParams(location.search).get("author") === "ALEXANDER" ? "ALEXANDER" : "ARKADY";
  var state = { ideas: [], filter: "", query: "", telegramConnected: false, instagramConnected: false, author: author };
  function integrationType() { return state.author === "ARKADY" ? "TELEGRAM" : "TELEGRAM_ALEXANDER"; }
  function setAuthor(author) {
    state.author = author;
    var connect = document.getElementById("socialSettings");
    connect.href = author === "ALEXANDER" ? "settings.html?instagram=ALEXANDER#instagramForm" : "settings.html#vkForm";
    connect.textContent = author === "ALEXANDER" ? "Подключить Instagram Александра" : "Настроить автопубликацию в ВК";
    state.telegramConnected = false;
    state.instagramConnected = false;
    document.getElementById("smmTitle").textContent = "СММщик " + (author === "ARKADY" ? "Аркадия" : "Александра");
    document.querySelectorAll("#authorFilters .filter").forEach(function (b) { b.classList.toggle("active", b.dataset.author === author); });
    history.replaceState(null, "", "smm.html?author=" + author);
    if (document.getElementById("styleStats")) document.getElementById("styleStats").textContent = "";
    state.ideas = [];
    document.getElementById("ideasTableBody").innerHTML = '<tr><td colspan="5" class="footer-note">Загрузка...</td></tr>';
    loadTelegramStatus().then(loadIdeas);
  }

  function showApiWarning(show) {
    var box = document.getElementById("apiWarning");
    document.getElementById("apiWarningUrl").textContent = window.API_BASE;
    box.style.display = show ? "block" : "none";
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  }

  // Публикация работает только если в Настройках подключён Telegram (см.
  // settings.js/settings.html, секция "Интеграции") — запрашиваем статус отдельно,
  // чтобы кнопка "Опубликовать" сразу показывала актуальное состояние, а не узнавала
  // об отсутствии канала только после клика и ошибки от backend.
  async function loadTelegramStatus() {
    var requestedAuthor = state.author;
    try {
      var res = await Auth.apiFetch("/integrations");
      if (!res.ok) return;
      var integrations = await res.json();
      if (state.author === requestedAuthor) {
        state.telegramConnected = requestedAuthor !== "ALEXANDER" && integrations.some(function (i) { return i.type === integrationType(); });
        state.instagramConnected = integrations.some(function (i) { return i.type === (state.author === "ALEXANDER" ? "INSTAGRAM_ALEXANDER" : "INSTAGRAM"); });
      }
    } catch (e) {}
  }

  async function loadIdeas() {
    var requestedAuthor = state.author;
    try {
      var res = await Auth.apiFetch("/content-ideas?author=" + requestedAuthor);
      if (!res.ok) throw new Error("bad status " + res.status);
      var ideas = await res.json();
      if (requestedAuthor !== state.author) return;
      state.ideas = ideas;
      var stats = JSON.parse(res.headers.get("X-Style-Stats") || "null");
      var note = document.getElementById("styleStats");
      if (note) note.textContent = !stats ? "" : !stats.samples ? "Память стиля начнёт пополняться после первой правки или публикации." :
        "Постов в памяти — " + stats.samples + " (архив Telegram — " + (stats.archive || 0) + ", из системы — " + (stats.local ?? stats.samples) + "). Сохранённых правок — " + stats.revisions +
        ". Изменено заголовков — " + stats.titles + ". Сокращено текстов — " + stats.shorter + ".";
      showApiWarning(false);
    } catch (e) {
      if (requestedAuthor !== state.author) return;
      showApiWarning(true);
      return;
    }

    var published = state.ideas.filter(function (i) { return i.published; }).length;
    document.getElementById("statTotal").textContent = state.ideas.length;
    document.getElementById("statPending").textContent = state.ideas.length - published;
    document.getElementById("statPublished").textContent = published;

    renderTable();
  }

  function matchesFilters(idea) {
    if (state.filter === "pending" && idea.published) return false;
    if (state.filter === "published" && !idea.published) return false;
    if (!state.query) return true;
    return (idea.title + " " + idea.topic).toLowerCase().indexOf(state.query) !== -1;
  }

  function renderTable() {
    var body = document.getElementById("ideasTableBody");
    var visible = state.ideas.filter(matchesFilters);

    if (state.ideas.length === 0) {
      body.innerHTML = '<tr><td colspan="5" class="footer-note">Готовые посты появятся здесь сами после обработки записей в Транскрибаторе-референте.</td></tr>';
      return;
    }
    if (visible.length === 0) {
      body.innerHTML = '<tr><td colspan="5" class="footer-note">Ничего не найдено по текущему фильтру.</td></tr>';
      return;
    }

    body.innerHTML = visible.map(function (idea) {
      var source = idea.job
        ? esc(idea.job.subject || idea.job.audioFileName) + '<br/><span class="footer-note">' + fmtDate(idea.job.createdAt) + "</span>"
        : "—";
      var publishBtn = (state.telegramConnected || state.instagramConnected)
        ? '<button type="button" class="btn btn-secondary btn-sm" data-publish-id="' + idea.id + '">' +
          "Опубликовать" + "</button>"
        : '<span class="footer-note">Подключите площадку в Настройках</span>';
      return (
        "<tr" + (idea.published ? ' style="opacity:.6"' : "") + ">" +
        '<td><button type="button" class="post-title-button" title="Редактировать заголовок" data-edit-id="' + idea.id + '">' + esc(idea.title) + ' ✎</button></td>'  +
        '<td style="white-space:pre-wrap">' + esc(idea.topic) + (idea.images && idea.images.length ? '<br>📷 ' + idea.images.length : '') + "</td>" +
        "<td>" + source + "</td>" +
        '<td><button class="btn btn-secondary btn-sm" data-edit-id="' + idea.id + '">Редактировать</button> ' + publishBtn + "</td>" +
        '<td><input type="checkbox" data-idea-id="' + idea.id + '"' + (idea.published ? " checked" : "") +
        ' style="width:18px;height:18px;accent-color:var(--color-primary);cursor:pointer" aria-label="Отметить выложенным" /></td>' +
        "</tr>"
      );
    }).join("");

    body.querySelectorAll("[data-edit-id]").forEach(function (btn) {
      btn.addEventListener("click", function () { openEditor(btn.dataset.editId); });
    });

    Array.prototype.forEach.call(body.querySelectorAll("[data-idea-id]"), function (cb) {
      cb.addEventListener("change", async function () {
        var id = cb.getAttribute("data-idea-id");
        cb.disabled = true;
        try {
          var res = await Auth.apiFetch("/content-ideas/" + id, { method: "PATCH", body: { published: cb.checked } });
          if (!res.ok) throw new Error("Не удалось обновить");
          var idea = state.ideas.find(function (i) { return i.id === id; });
          if (idea) idea.published = cb.checked;
          var published = state.ideas.filter(function (i) { return i.published; }).length;
          document.getElementById("statPending").textContent = state.ideas.length - published;
          document.getElementById("statPublished").textContent = published;
          renderTable();
        } catch (e) {
          cb.checked = !cb.checked;
          alert(e.message);
        } finally {
          cb.disabled = false;
        }
      });
    });

    Array.prototype.forEach.call(body.querySelectorAll("[data-publish-id]"), function (btn) {
      btn.addEventListener("click", async function () {
        var id = btn.getAttribute("data-publish-id");
        var idea = state.ideas.find(function (i) { return i.id === id; });
        if (!idea) return;
        openPublish(idea);
      });
    });
  }

  var socialDialog = document.getElementById("publishDialog"), socialIdea = null;
  function openPublish(idea) {
    socialIdea = idea;
    var sent = idea.publication || {};
    var tg = document.getElementById("publishTelegram"), ig = document.getElementById("publishInstagram");
    tg.closest("p").hidden = state.author === "ALEXANDER";
    tg.disabled = !state.telegramConnected || !!(sent.telegram && sent.telegram.sent);
    ig.disabled = !state.instagramConnected || !!(sent.instagram && sent.instagram.sent) || !idea.images.length;
    tg.checked = !tg.disabled; ig.checked = !ig.disabled;
    document.getElementById("publishTitle").textContent = idea.title;
    document.getElementById("publishResult").textContent =
      (sent.telegram && sent.telegram.sent ? "Telegram уже опубликован. " : "") +
      (sent.instagram && sent.instagram.sent ? "Instagram уже опубликован." : "");
    socialDialog.showModal();
  }
  document.getElementById("closePublish").onclick = function () { socialDialog.close(); };
  document.getElementById("confirmPublish").onclick = async function () {
    var button = this, result = document.getElementById("publishResult"), destinations = [];
    if (document.getElementById("publishTelegram").checked) destinations.push("telegram");
    if (document.getElementById("publishInstagram").checked) destinations.push("instagram");
    if (!destinations.length) { result.textContent = "Выберите доступную площадку."; return; }
    button.disabled = true; result.textContent = "Публикуем...";
    try {
      var res = await Auth.apiFetch("/content-ideas/" + socialIdea.id + "/publish-social", { method: "POST", body: { destinations: destinations } });
      var data = await res.json();
      if (!res.ok) throw Error(data.error || "Ошибка публикации");
      socialIdea.publication = data.publication;
      socialIdea.published = Object.values(data.publication).some(function (p) { return p.sent; });
      result.textContent = destinations.map(function (d) {
        return (d === "telegram" ? "Telegram" : "Instagram") + " — " + (data.errors[d] || "опубликовано");
      }).join(" · ");
      document.getElementById("publishTelegram").disabled = !!(data.publication.telegram && data.publication.telegram.sent) || !state.telegramConnected;
      document.getElementById("publishInstagram").disabled = !!(data.publication.instagram && data.publication.instagram.sent) || !state.instagramConnected || !socialIdea.images.length;
      document.getElementById("publishTelegram").checked = false;
      document.getElementById("publishInstagram").checked = false;
      await loadIdeas();
    } catch (e) { result.textContent = e.message; } finally { button.disabled = false; }
  };

  var dialog = document.getElementById("postEditor");
  var editor = document.getElementById("editBody");
  var titleEditor = document.getElementById("editTitle");
  var activeEditor = titleEditor, initialBody, initialTitle;
  [titleEditor, editor].forEach(function (field) {
    field.onfocus = function () {
      if (activeEditor !== field) savedRange = null;
      activeEditor = field;
    };
  });
  function titleText() { return titleEditor.textContent.trim(); }
  titleEditor.oninput = function () {
    document.getElementById("titleCount").textContent = titleText().length + " / 180";
  };
  titleEditor.onbeforeinput = function (e) {
    if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") e.preventDefault();
  };
  titleEditor.ondrop = function (e) { e.preventDefault(); };
  var images = [], initialImages, editingId = null, savedRange = null;
  function renderImages() {
    var box = document.getElementById("editImages");
    box.replaceChildren();
    images.forEach(function (src, index) {
      var item = document.createElement("div"), img = document.createElement("img"), remove = document.createElement("button");
      img.src = src; remove.type = "button"; remove.textContent = "Удалить";
      remove.onclick = function () { images.splice(index, 1); renderImages(); };
      item.append(img, remove); box.append(item);
    });
  }
  function openEditor(id) {
    var idea = state.ideas.find(function (i) { return i.id === id; });
    if (!idea) return;
    editingId = id; initialImages = idea.images || []; images = initialImages.slice(); savedRange = null;
    if (idea.titleHtml) titleEditor.innerHTML = idea.titleHtml; else titleEditor.textContent = idea.title;
    titleEditor.oninput();
    if (idea.richHtml) editor.innerHTML = idea.richHtml; else editor.textContent = idea.topic;
    document.getElementById("editError").textContent = "";
    initialTitle = titleEditor.innerHTML;
    initialBody = editor.innerHTML;
    renderImages(); dialog.showModal(); titleEditor.focus();
  }
  async function addImage(file) {
    var error = document.getElementById("editError");
    if (!file) return;
    if (images.length >= 5 || file.size > 5 * 1024 * 1024) { error.textContent = "Максимум 5 фото по 5 МБ"; return; }
    var form = new FormData(); form.append("image", file);
    try {
      var res = await Auth.apiFetch("/content-ideas/image", { method: "POST", body: form });
      var data = await res.json(); if (!res.ok) throw Error(data.error || "Ошибка загрузки");
      if (images.length < 5) { images.push(data.image); renderImages(); } error.textContent = "";
    } catch (e) { error.textContent = e.message; }
  }
  document.getElementById("editorTools").addEventListener("mousedown", function (e) {
    if (e.target.closest("button")) { var selection = window.getSelection(); if (selection.rangeCount && activeEditor.contains(selection.anchorNode)) savedRange = selection.getRangeAt(0).cloneRange(); e.preventDefault(); }
  });
  function restoreSelection() {
    activeEditor.focus(); var selection = window.getSelection();
    if (savedRange && activeEditor.contains(savedRange.commonAncestorContainer)) { selection.removeAllRanges(); selection.addRange(savedRange); }
  }
  document.querySelectorAll("[data-cmd]").forEach(function (btn) { btn.onclick = function () { restoreSelection(); document.execCommand(btn.dataset.cmd); }; });
  document.getElementById("editEmoji").onclick = function () {
    var emoji = prompt("Введите или вставьте смайлик", "😊");
    if (emoji) { restoreSelection(); document.execCommand("insertText", false, emoji); }
  };
  document.getElementById("editLink").onclick = function () {
    var url = prompt("Адрес ссылки (https://)");
    if (url && /^https?:\/\//i.test(url)) { restoreSelection(); document.execCommand("createLink", false, url); }
  };
  document.getElementById("editImage").onclick = function () { document.getElementById("imageFile").click(); };
  document.getElementById("imageFile").onchange = function (e) { addImage(e.target.files[0]); e.target.value = ""; };
  dialog.addEventListener("paste", function (e) {
    if (!editor.contains(e.target) && !titleEditor.contains(e.target)) return;
    e.preventDefault();
    var files = Array.from(e.clipboardData.files).filter(function (f) { return f.type.startsWith("image/"); });
    if (files.length) files.forEach(addImage);
    else {
      var text = e.clipboardData.getData("text/plain");
      document.execCommand("insertText", false, titleEditor.contains(e.target) ? text.replace(/[\r\n]+/g, " ") : text);
    }
  });
  document.getElementById("closeEditor").onclick = function () { dialog.close(); };
  document.getElementById("savePost").onclick = async function () {
    var btn = this, error = document.getElementById("editError"); btn.disabled = true;
    try {
      if (!titleText() || titleText().length > 180) {
        titleEditor.focus();
        throw Error("Введите заголовок длиной от 1 до 180 символов");
      }
      var changes = {};
      if (titleEditor.innerHTML !== initialTitle) { changes.title = titleText(); changes.titleHtml = titleEditor.innerHTML; }
      if (images.length !== initialImages.length || images.some(function (src, i) { return src !== initialImages[i]; })) changes.images = images;
      if (editor.innerHTML !== initialBody) {
        changes.topic = editor.innerText;
        changes.richHtml = editor.innerHTML;
      }
      var res = await Auth.apiFetch("/content-ideas/" + editingId, { method: "PATCH", body: changes });
      var data = await res.json(); if (!res.ok) throw Error(typeof data.error === "string" ? data.error : "Проверьте длину и содержимое поста");
      dialog.close(); await loadIdeas();
    } catch (e) { error.textContent = e.message; } finally { btn.disabled = false; }
  };

  Array.prototype.forEach.call(document.querySelectorAll("#statusFilters .filter"), function (btn) {
    btn.addEventListener("click", function () {
      state.filter = btn.getAttribute("data-filter");
      Array.prototype.forEach.call(document.querySelectorAll("#statusFilters .filter"), function (b) { b.classList.toggle("active", b === btn); });
      renderTable();
    });
  });

  document.getElementById("globalSearchInput").addEventListener("input", function (e) {
    state.query = e.target.value.trim().toLowerCase();
    renderTable();
  });

  document.querySelectorAll("#authorFilters .filter").forEach(function (btn) {
    btn.addEventListener("click", function () { setAuthor(btn.dataset.author); });
  });
  setAuthor(author);
})();
