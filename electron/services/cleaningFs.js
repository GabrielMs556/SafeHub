const fs = require('fs');
const path = require('path');
const os = require('os');

function cleanContents(target, result, { minAgeHours = 0, now = Date.now() } = {}) {
  const absolute = path.resolve(target);
  const forbidden = [path.parse(absolute).root, os.homedir(), process.env.SystemRoot, process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map(value => path.resolve(value).toLowerCase());
  if (forbidden.includes(absolute.toLowerCase())) throw new Error('Limpeza recusada: diretório amplo ou protegido.');
  let root;
  try {
    if (fs.lstatSync(absolute).isSymbolicLink()) { result.skippedFiles++; return; }
    root = fs.realpathSync(absolute);
  } catch { result.skippedFiles++; return; }
  function visit(file) {
    try {
      const st = fs.lstatSync(file);
      if (st.isSymbolicLink()) { result.skippedFiles++; return; }
      const actual = fs.realpathSync(file);
      const relative = path.relative(root, actual);
      if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) { result.skippedFiles++; return; }
      if (st.isDirectory()) {
        for (const entry of fs.readdirSync(file)) visit(path.join(file, entry));
        if (file !== absolute) { try { fs.rmdirSync(file); } catch {} }
      } else if (st.isFile()) {
        if (minAgeHours > 0 && (now - st.mtimeMs < minAgeHours * 3600000 || now - st.birthtimeMs < minAgeHours * 3600000)) { result.skippedFiles++; return; }
        fs.unlinkSync(file);
        result.freedBytes += st.size;
        result.deletedFiles++;
      }
    } catch { result.skippedFiles++; }
  }
  visit(absolute);
}
module.exports = { cleanContents };
