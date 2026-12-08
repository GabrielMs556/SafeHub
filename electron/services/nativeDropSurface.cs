using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Net.Sockets;
using System.Diagnostics;
using System.ComponentModel;
using System.Security.Principal;

public static class SafeHubDropLauncher {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct StartupInfo {
        public int size; public string reserved, desktop, title; public int x,y,width,height,xChars,yChars,fill,flags;
        public short show, reservedSize; public IntPtr reservedBytes, input, output, error;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process, thread; public uint processId, threadId; }
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr attributes, int level, int type, out IntPtr duplicate);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessWithTokenW(IntPtr token, uint logon, string application, StringBuilder command, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInfo process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static string Quote(string value) { if (value.IndexOf('"') >= 0) throw new ArgumentException("Invalid path"); return "\"" + value + "\""; }
    public static uint Launch(string script, long owner, int port, string token) {
        uint pid; GetWindowThreadProcessId(GetShellWindow(), out pid);
        if (pid == 0) throw new InvalidOperationException("O Explorador do Windows não está disponível para iniciar o receptor de arquivos.");
        IntPtr shell = OpenProcess(0x1000, false, pid), original = IntPtr.Zero, desktopToken = IntPtr.Zero;
        if (shell == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        try {
            if (!OpenProcessToken(shell, 0xa, out original) || !DuplicateTokenEx(original, 0xf01ff, IntPtr.Zero, 2, 1, out desktopToken)) throw new Win32Exception(Marshal.GetLastWin32Error());
            string executable = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe");
            var arguments = new StringBuilder(Quote(executable) + " -NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File " + Quote(script) + " -ParentHandle " + owner + " -Port " + port + " -Token " + token);
            var startup = new StartupInfo(); startup.size = Marshal.SizeOf(startup); startup.desktop = "winsta0\\default";
            ProcessInfo process;
            if (!CreateProcessWithTokenW(desktopToken, 0, executable, arguments, 0x08000000, IntPtr.Zero, Path.GetDirectoryName(script), ref startup, out process)) throw new Win32Exception(Marshal.GetLastWin32Error());
            CloseHandle(process.thread); CloseHandle(process.process);
            return process.processId;
        } finally { if (desktopToken != IntPtr.Zero) CloseHandle(desktopToken); if (original != IntPtr.Zero) CloseHandle(original); CloseHandle(shell); }
    }
}

// A child control inside SafeHub, not a desktop-wide drop target. It only
// receives file paths; scanning remains in the normal validated scan queue.
public sealed class SafeHubDropSurface : Form {
    const int WM_DROPFILES = 0x233;
    [DllImport("user32.dll", SetLastError=true)] static extern bool ChangeWindowMessageFilterEx(IntPtr hwnd, uint message, uint action, IntPtr change);
    [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll", EntryPoint="SetWindowLongW")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll", SetLastError=true)] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] static extern IntPtr SetWindowLongPtr(IntPtr hwnd, int index, IntPtr value);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("shell32.dll")] static extern void DragAcceptFiles(IntPtr hwnd, bool accept);
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern uint DragQueryFileW(IntPtr drop, uint index, StringBuilder file, uint size);
    [DllImport("shell32.dll")] static extern void DragFinish(IntPtr drop);
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly ConcurrentQueue<string> commands = new ConcurrentQueue<string>();
    readonly IntPtr parent;
    readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer();
    volatile bool inputClosed;
    bool enabled;
    readonly object outputLock = new object();
    readonly TextReader input;
    readonly TextWriter output;
    readonly bool desktopReceiver;
    Rectangle requested;
    Rectangle positioned;
    bool raisedForPointer;
    bool announcedPosition;
    int dispatchPending;
    sealed class WindowOwner : IWin32Window {
        readonly IntPtr handle;
        public WindowOwner(IntPtr value) { handle = value; }
        public IntPtr Handle { get { return handle; } }
    }

    void Emit(object value) { lock(outputLock) { output.WriteLine(json.Serialize(value)); output.Flush(); } }
    SafeHubDropSurface(IntPtr owner) : this(owner, Console.In, Console.Out, false) {}
    SafeHubDropSurface(IntPtr owner, TextReader readerInput, TextWriter writerOutput, bool desktop) {
        parent = owner;
        input = readerInput; output = writerOutput; desktopReceiver = desktop;
        FormClosed += delegate { Application.ExitThread(); };
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Color.FromArgb(22, 30, 46);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 11);
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        IntPtr handle = Handle;
        if (desktopReceiver) {
            SetWindowLong(handle, -16, unchecked((int)0x86000000)); // independent popup, not an elevated child
            SetWindowLong(handle, -20, 0x08000080); // no activation, tool window
            // Chromium draws the visible field at compositor speed. Keep only
            // a nonzero-alpha input surface here (zero alpha loses hit testing).
            Opacity = 1.0 / 255.0;
            if (IntPtr.Size == 8) SetWindowLongPtr(handle, -8, parent); else SetWindowLong(handle, -8, parent.ToInt32());
            AllowDrop = true;
            DragEnter += delegate(object sender, DragEventArgs args) { args.Effect = enabled && args.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None; Emit(new { type = "drag", active = args.Effect == DragDropEffects.Copy }); };
            DragLeave += delegate { Emit(new { type = "drag", active = false }); };
            DragOver += delegate(object sender, DragEventArgs args) { args.Effect = enabled && args.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None; };
            DragDrop += delegate(object sender, DragEventArgs args) {
                Emit(new { type = "drag", active = false });
                if (!enabled) return;
                try { var files = args.Data.GetData(DataFormats.FileDrop) as string[]; EmitFiles(files); }
                catch { Emit(new { type = "error", message = "Não foi possível receber a lista de arquivos do Explorador." }); }
            };
        } else {
            SetWindowLong(handle, -16, unchecked((int)0x46000000));
            SetParent(handle, parent);
        }
        // Only this child receives the three shell file-transfer messages.
        foreach (uint message in new uint[] { WM_DROPFILES, 0x49, 0x4a }) {
            if (!desktopReceiver && !ChangeWindowMessageFilterEx(handle, message, 1, IntPtr.Zero))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        }
        tick.Interval = 16;
        tick.Tick += delegate {
            if (inputClosed || !IsWindow(parent)) { Close(); Application.ExitThread(); return; }
            DrainCommands();
            if (desktopReceiver && enabled) {
                try { PositionSurface(); }
                catch { enabled = false; Hide(); Emit(new { type = "error", message = "A área de arquivos perdeu o posicionamento e precisa ser reativada." }); }
            }
        };
        tick.Start();
        var reader = new Thread(delegate() {
            try { string line; while ((line = input.ReadLine()) != null) { if (line.Length <= 4096) { commands.Enqueue(line); DispatchCommands(); } } }
            catch (IOException) {}
            catch (ObjectDisposedException) {}
            finally { inputClosed = true; }
        });
        reader.IsBackground = true;
        reader.Start();
        Emit(new { type = "ready", elevated = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator), processId = Process.GetCurrentProcess().Id, parentFound = IsWindow(parent) });
    }
    void DispatchCommands() {
        if (Interlocked.Exchange(ref dispatchPending, 1) != 0) return;
        try { BeginInvoke(new MethodInvoker(DrainCommands)); }
        catch (InvalidOperationException) { Interlocked.Exchange(ref dispatchPending, 0); }
    }
    void DrainCommands() {
        string command, latest = null;
        while (commands.TryDequeue(out command)) latest = command;
        if (latest != null) {
            try { UpdateSurface(json.Deserialize<Dictionary<string, object>>(latest)); }
            catch { Emit(new { type = "error", message = "Não foi possível atualizar a área nativa de arquivos." }); }
        }
        Interlocked.Exchange(ref dispatchPending, 0);
        if (!commands.IsEmpty) DispatchCommands();
    }
    void UpdateSurface(Dictionary<string, object> value) {
        enabled = value.ContainsKey("enabled") && Convert.ToBoolean(value["enabled"]);
        tick.Interval = enabled ? 16 : 100;
        if (!enabled) { ReleasePointerPriority(); announcedPosition = false; DragAcceptFiles(Handle, false); if (desktopReceiver) Hide(); else ShowWindow(Handle, 0); return; }
        int x = Convert.ToInt32(value["x"]), y = Convert.ToInt32(value["y"]);
        int width = Convert.ToInt32(value["width"]), height = Convert.ToInt32(value["height"]);
        if (x < 0 || y < 0 || width < 1 || height < 1 || width > 20000 || height > 20000) { Hide(); return; }
        if (value.ContainsKey("background")) BackColor = ColorTranslator.FromHtml((string)value["background"]);
        if (value.ContainsKey("foreground")) ForeColor = ColorTranslator.FromHtml((string)value["foreground"]);
        requested = new Rectangle(x, y, width, height);
        PositionSurface();
        DragAcceptFiles(Handle, true);
        if (!desktopReceiver) Invalidate();
        if (!desktopReceiver) Emit(new { type = "positioned" });
    }
    void PositionSurface() {
        if (desktopReceiver && (IsIconic(parent) || !IsWindowVisible(parent))) { ReleasePointerPriority(); Hide(); positioned = Rectangle.Empty; announcedPosition = false; return; }
        var origin = new Point(requested.X, requested.Y);
        if (desktopReceiver && !ClientToScreen(parent, ref origin)) return;
        var next = new Rectangle(origin, requested.Size);
        if (positioned != next || !IsWindowVisible(Handle)) {
            if (desktopReceiver && !Visible) {
                Point mouse;
                bool parentActive = BelongsToTarget(GetForegroundWindow(), parent, Handle);
                bool enteringField = GetCursorPos(out mouse) && next.Contains(mouse) && BelongsToTarget(WindowFromPoint(mouse), parent, Handle);
                if (!parentActive && !enteringField) return;
                Show(new WindowOwner(parent));
            }
            if (!SetWindowPos(Handle, IntPtr.Zero, next.X, next.Y, next.Width, next.Height, 0x10 | 0x40 | 0x4)) throw new Win32Exception(Marshal.GetLastWin32Error());
            positioned = next; announcedPosition = false;
        }
        if (desktopReceiver) UpdatePointerTarget();
    }
    static bool BelongsToTarget(IntPtr window, IntPtr owner, IntPtr receiver) {
        return window == receiver || GetAncestor(window, 2) == receiver || window == owner || GetAncestor(window, 2) == owner;
    }
    void ReleasePointerPriority() {
        if (raisedForPointer) SetWindowPos(Handle, new IntPtr(-2), 0, 0, 0, 0, 0x1 | 0x2 | 0x10);
        raisedForPointer = false;
    }
    void UpdatePointerTarget() {
        Point mouse;
        if (!GetCursorPos(out mouse)) return;
        IntPtr underPointer = WindowFromPoint(mouse);
        bool overField = positioned.Contains(mouse) && BelongsToTarget(underPointer, parent, Handle);
        // A separate standard-user popup can be behind Chromium even though it
        // reports WS_VISIBLE. Raise only this field while the pointer is over it,
        // never activate it or leave it on top of unrelated applications.
        if (overField && !raisedForPointer) {
            SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10); // topmost, no move/size/activation
            raisedForPointer = true;
        } else if (raisedForPointer && !overField) {
            ReleasePointerPriority();
            if (!BelongsToTarget(GetForegroundWindow(), parent, Handle)) { Hide(); positioned = Rectangle.Empty; announcedPosition = false; }
        }
        var middle = new Point(positioned.Left + positioned.Width / 2, positioned.Top + positioned.Height / 2);
        IntPtr hit = WindowFromPoint(middle);
        if (!announcedPosition && IsWindowVisible(Handle) && (hit == Handle || GetAncestor(hit, 2) == Handle)) {
            announcedPosition = true;
            Emit(new { type = "positioned" });
        }
    }
    void EmitFiles(string[] files) {
        if (files == null || files.Length == 0 || files.Length > 100) { Emit(new { type = "error", message = "Solte de 1 a 100 arquivos por fila." }); return; }
        Emit(new { type = "files", files = files });
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);
        if (desktopReceiver) return;
        using (var pen = new Pen(Color.FromArgb(80, 145, 180), 2)) {
            pen.DashStyle = System.Drawing.Drawing2D.DashStyle.Dash;
            e.Graphics.DrawRectangle(pen, 1, 1, Math.Max(1, Width - 3), Math.Max(1, Height - 3));
        }
        TextRenderer.DrawText(e.Graphics, "Arraste e solte seus arquivos aqui para analisar um por um (até 100 por fila).", Font,
            new Rectangle(14, 6, Math.Max(1, Width - 28), Math.Max(1, Height - 12)), ForeColor,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak);
    }
    protected override void WndProc(ref Message message) {
        if (desktopReceiver && enabled && (message.Msg == 0x20a || message.Msg == 0x20e)) {
            long value = message.WParam.ToInt64();
            int delta = unchecked((short)((value >> 16) & 0xffff));
            bool horizontal = message.Msg == 0x20e || (value & 4) != 0;
            if ((value & 8) == 0) Emit(new { type = "wheel", deltaX = horizontal ? (message.Msg == 0x20e ? delta : -delta) : 0, deltaY = horizontal ? 0 : -delta });
            message.Result = IntPtr.Zero;
            return;
        }
        if (message.Msg == WM_DROPFILES) {
            try {
                uint count = DragQueryFileW(message.WParam, 0xffffffff, null, 0);
                if (!enabled) return;
                if (count == 0 || count > 100) { Emit(new { type = "error", message = "Solte de 1 a 100 arquivos por fila." }); return; }
                var files = new List<string>();
                for (uint i = 0; i < count; i++) {
                    uint size = DragQueryFileW(message.WParam, i, null, 0);
                    if (size == 0 || size > 32767) throw new IOException("Invalid file path");
                    var file = new StringBuilder((int)size + 1);
                    DragQueryFileW(message.WParam, i, file, size + 1);
                    files.Add(file.ToString());
                }
                Emit(new { type = "files", files = files });
            } catch { Emit(new { type = "error", message = "Não foi possível receber os arquivos arrastados." }); }
            finally { DragFinish(message.WParam); }
            message.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref message);
    }
    protected override void Dispose(bool disposing) {
        if (disposing) { tick.Stop(); tick.Dispose(); }
        base.Dispose(disposing);
    }
    [STAThread] public static void Run(long owner) {
        try {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
            Application.EnableVisualStyles();
            using (var surface = new SafeHubDropSurface(new IntPtr(owner))) Application.Run();
        } catch (Exception error) {
            Console.Out.WriteLine(new JavaScriptSerializer().Serialize(new { type = "error", message = error.Message }));
            Console.Out.Flush();
        }
    }
    [STAThread] public static void RunConnected(long owner, int port, string token) {
        using (var client = new TcpClient()) {
            client.NoDelay = true;
            client.Connect("127.0.0.1", port);
            using (var stream = client.GetStream())
            using (var reader = new StreamReader(stream, new UTF8Encoding(false)))
            using (var writer = new StreamWriter(stream, new UTF8Encoding(false))) {
                writer.AutoFlush = true;
                writer.WriteLine(new JavaScriptSerializer().Serialize(new { token = token }));
                try {
                    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
                    Application.EnableVisualStyles();
                    using (var surface = new SafeHubDropSurface(new IntPtr(owner), reader, writer, true)) Application.Run();
                } catch (Exception error) { writer.WriteLine(new JavaScriptSerializer().Serialize(new { type = "error", message = error.Message })); }
            }
        }
    }
}
