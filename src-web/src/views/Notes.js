import { loadPersisted, savePersisted } from "../core/persistence.js";

export function Notes() {
  const el = document.createElement("div");
  el.className = "notes-view";
  const persisted = loadPersisted();
  const initial = persisted.notes || "# Notas\n\nEscribe lo que quieras. Markdown soportado en vista preview.\n";

  el.innerHTML = `
    <div class="notes-toolbar">
      <div class="notes-tabs">
        <button class="btn notes-tab active" data-mode="edit">Editar</button>
        <button class="btn notes-tab" data-mode="preview">Vista previa</button>
      </div>
      <div style="flex:1"></div>
      <span class="notes-saved" id="notes-saved">Guardado</span>
    </div>
    <textarea class="notes-editor" id="notes-editor">${escHtml(initial)}</textarea>
    <div class="notes-preview" id="notes-preview" style="display:none"></div>
  `;

  const editor = el.querySelector("#notes-editor");
  const preview = el.querySelector("#notes-preview");
  const saved = el.querySelector("#notes-saved");

  let saveTimer = null;
  editor.addEventListener("input", () => {
    saved.textContent = "Guardando...";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      savePersisted({ notes: editor.value });
      saved.textContent = "Guardado";
    }, 600);
  });

  el.querySelectorAll(".notes-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      el.querySelectorAll(".notes-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const mode = btn.dataset.mode;
      if (mode === "preview") {
        preview.innerHTML = renderMarkdown(editor.value);
        preview.style.display = "";
        editor.style.display = "none";
      } else {
        editor.style.display = "";
        preview.style.display = "none";
      }
    });
  });

  return el;
}

// Minimal markdown renderer — headings, bold, italic, code, bullets, links.
function renderMarkdown(md) {
  let out = md
    .replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/^- (.*)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>)(?:\n(?=<li>))/gs, "$1");
  out = out.replace(/(<li>.*<\/li>)/gs, "<ul>$1</ul>");
  out = out.replace(/\n\n/g, "</p><p>");
  return `<p>${out}</p>`;
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
