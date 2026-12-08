using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;

// Runs inside the elevated PowerShell, writing only to its own console buffer.
// No global keystrokes, focus switching or input to other windows.
public static class SafeHubConsoleBridge {
    [StructLayout(LayoutKind.Explicit, Size = 20, CharSet = CharSet.Unicode)]
    struct InputRecord {
        [FieldOffset(0)] public short EventType;
        [FieldOffset(4)] public int KeyDown;
        [FieldOffset(8)] public short RepeatCount;
        [FieldOffset(10)] public short VirtualKey;
        [FieldOffset(12)] public short ScanCode;
        [FieldOffset(14)] public char UnicodeChar;
        [FieldOffset(16)] public int ControlState;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr GetStdHandle(int kind);
    [DllImport("kernel32.dll", EntryPoint = "WriteConsoleInputW", SetLastError = true)]
    static extern bool WriteInput(IntPtr handle, InputRecord[] records, uint count, out uint written);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool FlushConsoleInputBuffer(IntPtr handle);
    [StructLayout(LayoutKind.Sequential)]
    struct Coord { public short X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public short Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct BufferInfo {
        public Coord Size, Cursor;
        public short Attributes;
        public Rect Window;
        public Coord Maximum;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetConsoleScreenBufferInfo(IntPtr handle, out BufferInfo info);
    [DllImport("kernel32.dll", EntryPoint = "ReadConsoleOutputCharacterW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool ReadOutput(IntPtr handle, StringBuilder text, uint count, Coord start, out uint read);

    static readonly object gate = new object();
    static NamedPipeClientStream pipe;
    static StreamWriter writer;
    static bool active;

    public static void Start(string name, string token) {
        pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut);
        pipe.Connect(15000);
        writer = new StreamWriter(pipe, new UTF8Encoding(false));
        writer.AutoFlush = true;
        writer.WriteLine(token);
        active = true;
        writer.WriteLine("READY");
        var thread = new Thread(Receive);
        thread.IsBackground = true;
        thread.Start();
        var monitor = new Thread(Observe);
        monitor.IsBackground = true;
        monitor.Start();
    }

    static void Observe() {
        string previous = null;
        bool reported = false;
        while (true) {
            lock (gate) {
                if (!active) return;
                try {
                    var handle = GetStdHandle(-11);
                    BufferInfo info;
                    if (!GetConsoleScreenBufferInfo(handle, out info) || info.Size.X < 1)
                        throw new Exception("Console indisponivel");
                    int bottom = Math.Min(info.Size.Y - 1, Math.Max(info.Cursor.Y, info.Window.Bottom));
                    int rows = Math.Max(1, Math.Min(80, 8000 / info.Size.X));
                    int top = Math.Max(0, bottom - rows + 1);
                    var start = new Coord(); start.Y = (short)top;
                    int count = Math.Min(8000, (bottom - top + 1) * info.Size.X);
                    var raw = new StringBuilder(count);
                    uint read;
                    if (!ReadOutput(handle, raw, (uint)count, start, out read)) throw new Exception("Leitura indisponivel");
                    // Keep rows separate so padded terminal cells do not split words.
                    var text = new StringBuilder();
                    string cells = raw.ToString();
                    for (int offset = 0; offset < cells.Length; offset += info.Size.X) {
                        int length = Math.Min(info.Size.X, cells.Length - offset);
                        text.Append(cells.Substring(offset, length).TrimEnd());
                        text.Append('\n');
                    }
                    string screen = text.ToString();
                    if (screen != previous) {
                        writer.WriteLine("SCREEN:" + Convert.ToBase64String(Encoding.UTF8.GetBytes(screen)));
                        previous = screen;
                    }
                } catch {
                    if (!reported) {
                        try { writer.WriteLine("CAPTURE_ERROR"); } catch { return; }
                        reported = true;
                    }
                }
            }
            Thread.Sleep(200);
        }
    }

    static void Receive() {
        try {
            using (var reader = new StreamReader(pipe, Encoding.UTF8)) {
                string line;
                while ((line = reader.ReadLine()) != null) {
                    lock (gate) {
                        if (!active) return;
                        try {
                            // Each message is UTF-8 text encoded as Base64, including
                            // the final carriage return only when Enter was requested.
                            string text = Encoding.UTF8.GetString(Convert.FromBase64String(line));
                            if (text.Length > 2001) throw new Exception("Resposta muito longa.");
                            var records = new InputRecord[text.Length * 2];
                            for (int i = 0; i < text.Length; i++) {
                                var key = new InputRecord();
                                key.EventType = 1;
                                key.KeyDown = 1;
                                key.RepeatCount = 1;
                                key.UnicodeChar = text[i];
                                key.VirtualKey = text[i] == '\r' ? (short)13 : (short)0;
                                records[i * 2] = key;
                                key.KeyDown = 0;
                                records[i * 2 + 1] = key;
                            }
                            uint written;
                            if (!WriteInput(GetStdHandle(-10), records, (uint)records.Length, out written) || written != records.Length)
                                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                            writer.WriteLine("OK");
                        } catch {
                            writer.WriteLine("ERROR");
                        }
                    }
                }
            }
        } catch { /* The application or console was closed. */ }
        finally { lock (gate) { active = false; } }
    }

    public static void Complete() {
        lock (gate) {
            active = false;
            // Do not let an answer queued just before completion become a new
            // command at the interactive administrator prompt.
            FlushConsoleInputBuffer(GetStdHandle(-10));
            try { writer.WriteLine("DONE"); } catch { }
            try { pipe.Dispose(); } catch { }
        }
    }
}
