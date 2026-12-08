const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Encodes a PowerShell script as UTF-16LE Base64 for -EncodedCommand.
 */
function encodeCommand(script) {
  const utf8Prefix = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ';
  const fullScript = utf8Prefix + script;
  return Buffer.from(fullScript, 'utf16le').toString('base64');
}

function killProcessTree(child) {
  if (!child) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    }
    child.kill();
    child.stdout?.destroy();
    child.stderr?.destroy();
  } catch {}
}

/**
 * Runs a PowerShell script and resolves with { code, stdout, stderr }.
 * Uses -EncodedCommand for short scripts and a UTF-8 BOM temp .ps1 file for large scripts
 * to avoid Windows' 32KB CreateProcess command-line limit (ENAMETOOLONG).
 */
function runPs(script, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    let tempFile = null;
    let args;

    if (script.length > 3500) {
      const prefix = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n$OutputEncoding = [System.Text.Encoding]::UTF8\r\n';
      tempFile = path.join(os.tmpdir(), `safehub-ps-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`);
      fs.writeFileSync(tempFile, `\uFEFF${prefix}${script}`, 'utf8');
      args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tempFile];
    } else {
      args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeCommand(script)];
    }

    const cleanupTemp = () => {
      if (tempFile) {
        try { fs.unlinkSync(tempFile); } catch {}
        tempFile = null;
      }
    };

    const child = spawn('powershell.exe', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          if (!settled) {
            settled = true;
            killProcessTree(child);
            cleanupTemp();
            reject(new Error(`PowerShell timeout after ${timeoutMs}ms`));
          }
        }, timeoutMs)
      : null;

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      cleanupTemp();
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      cleanupTemp();
      if (!settled) {
        settled = true;
        resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });
  });
}

/**
 * Runs a PowerShell script that outputs JSON (via ConvertTo-Json) and parses it.
 */
async function runPsJson(script, options = {}) {
  const { code, stdout, stderr } = await runPs(script, options);
  if (code !== 0) throw new Error(stderr || `O PowerShell não concluiu a operação (código ${code}).`);
  if (!stdout) {
    if (code !== 0 && stderr) {
      throw new Error(stderr);
    }
    return null;
  }
  try {
    return JSON.parse(stdout);
  } catch (err) {
    const firstObj = stdout.indexOf('{');
    const firstArr = stdout.indexOf('[');
    let idx = -1;
    if (firstObj >= 0 && firstArr >= 0) idx = Math.min(firstObj, firstArr);
    else idx = Math.max(firstObj, firstArr);

    if (idx > 0) {
      try {
        return JSON.parse(stdout.slice(idx));
      } catch {}
    }
    throw new Error(`Falha ao interpretar JSON do PowerShell (code=${code}): ${err.message}\nOutput: ${stdout.slice(0, 400)}`);
  }
}

// Standard CP850 (OEM Portuguese/Western) high-byte mapping (0x80..0xFF)
const CP850_HIGH = [
  0x00C7, 0x00FC, 0x00E9, 0x00E2, 0x00E4, 0x00E0, 0x00E5, 0x00E7,
  0x00EA, 0x00EB, 0x00E8, 0x00EF, 0x00EE, 0x00EC, 0x00C4, 0x00C5,
  0x00C9, 0x00E6, 0x00C6, 0x00F4, 0x00F6, 0x00F2, 0x00FB, 0x00F9,
  0x00FF, 0x00D6, 0x00DC, 0x00F8, 0x00A3, 0x00D8, 0x00D7, 0x0192,
  0x00E1, 0x00ED, 0x00F3, 0x00FA, 0x00F1, 0x00D1, 0x00AA, 0x00BA,
  0x00BF, 0x00AE, 0x00AC, 0x00BD, 0x00BC, 0x00A1, 0x00AB, 0x00BB,
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x00C1, 0x00C2, 0x00C0,
  0x00A9, 0x2563, 0x2551, 0x2557, 0x255D, 0x00A2, 0x00A5, 0x2510,
  0x2514, 0x2534, 0x252C, 0x251C, 0x2500, 0x253C, 0x00E3, 0x00C3,
  0x255A, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256C, 0x00A4,
  0x00F0, 0x00D0, 0x00CA, 0x00CB, 0x00C8, 0x0131, 0x00CD, 0x00CE,
  0x00CF, 0x2518, 0x250C, 0x2588, 0x2584, 0x00A6, 0x00CC, 0x2580,
  0x00D3, 0x00DF, 0x00D4, 0x00D2, 0x00F5, 0x00D5, 0x00B5, 0x00FE,
  0x00DE, 0x00DA, 0x00DB, 0x00D9, 0x00FD, 0x00DD, 0x00AF, 0x00B4,
  0x00AD, 0x00B1, 0x2017, 0x00BE, 0x00B6, 0x00A7, 0x00F7, 0x00B8,
  0x00B0, 0x00A8, 0x00B7, 0x00B9, 0x00B3, 0x00B2, 0x25A0, 0x00A0,
];

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

function decodeNativeChunk(buf) {
  if (!buf || !buf.length) return '';
  // Detect UTF-16LE (common in sfc.exe)
  let zeroCount = 0;
  const sampleLen = Math.min(buf.length, 64);
  for (let i = 1; i < sampleLen; i += 2) {
    if (buf[i] === 0) zeroCount++;
  }
  if (sampleLen >= 4 && zeroCount >= Math.floor(sampleLen / 4)) {
    return buf.toString('utf16le');
  }
  try {
    return utf8FatalDecoder.decode(buf);
  } catch {
    let out = '';
    for (let i = 0; i < buf.length; i++) {
      const b = buf[i];
      out += b < 0x80 ? String.fromCharCode(b) : String.fromCharCode(CP850_HIGH[b - 0x80]);
    }
    return out;
  }
}

/**
 * Streams stdout/stderr lines from an executable (e.g., sfc, dism, MpCmdRun, powershell)
 * back to an onLine callback.
 */
function streamExecutable(executable, args = [], onLine = () => {}, { isPowerShell = false, onSpawn = null } = {}) {
  return new Promise((resolve, reject) => {
    const finalExe = isPowerShell ? 'powershell.exe' : executable;
    const finalArgs = isPowerShell
      ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeCommand(args)]
      : args;

    const child = spawn(finalExe, finalArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let fullOut = '';
    let fullErr = '';
    let cancelled = false;

    if (typeof onSpawn === 'function') {
      onSpawn(() => {
        cancelled = true;
        killProcessTree(child);
      });
    }

    const emitLines = (text, stream) => {
      const cleaned = text.replace(/\0/g, '');
      const lines = cleaned.split(/\r\n|\n|\r/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          onLine(trimmed, stream);
        }
      }
    };

    child.stdout.on('data', (chunk) => {
      const str = decodeNativeChunk(chunk);
      fullOut += str;
      emitLines(str, 'stdout');
    });

    child.stderr.on('data', (chunk) => {
      const str = decodeNativeChunk(chunk);
      fullErr += str;
      emitLines(str, 'stderr');
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      resolve({ code, cancelled, stdout: fullOut, stderr: fullErr });
    });
  });
}

module.exports = {
  runPs,
  runPsJson,
  streamExecutable,
};
