const { spawn, execFile } = require('child_process');
const { StringDecoder } = require('string_decoder');

// Streaming UTF-8 output without accumulating a whole-disk scan in memory.
function runScannerTool(exe, args, onLine, onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let cancelled = false;
    const readers = [];
    for (const [stream, name] of [[child.stdout, 'stdout'], [child.stderr, 'stderr']]) {
      const decoder = new StringDecoder('utf8');
      let buffer = '';
      function consume(text, final = false) {
        buffer += text;
        let newline;
        while ((newline = buffer.search(/[\r\n]/)) >= 0) {
          const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
          if (line) onLine(line, name);
        }
        if (buffer.length > 32768) { onLine(buffer.slice(0, 32768), name); buffer = ''; }
        if (final && buffer.trim()) { onLine(buffer.trim(), name); buffer = ''; }
      }
      stream.on('data', chunk => consume(decoder.write(chunk)));
      readers.push(() => consume(decoder.end(), true));
    }
    onSpawn?.(() => {
      if (cancelled) return;
      cancelled = true;
      if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
        if (error && child.exitCode == null) child.kill();
      });
      else child.kill();
    });
    child.on('error', reject);
    child.on('close', code => { readers.forEach(flush => flush()); resolve({ code, cancelled }); });
  });
}
module.exports = { runScannerTool };
