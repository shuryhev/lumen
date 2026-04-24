// Tiny browser-side path utilities (subset of Node's path for our needs)
function relative(from, to) {
  if (!from || !to) return to || "";
  const f = from.replace(/\/+$/, "");
  if (to === f) return ".";
  if (to.startsWith(f + "/")) return to.slice(f.length + 1);
  return to;
}

function basename(p) {
  if (!p) return "";
  const parts = p.split("/");
  return parts[parts.length - 1] || parts[parts.length - 2] || p;
}

function dirname(p) {
  if (!p) return "";
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}

export default { relative, basename, dirname };
