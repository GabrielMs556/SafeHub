# Hidden-window integration test: no file is opened, executed, or scanned.
$ErrorActionPreference = 'Stop'
$productionSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../electron/services/nativeDropSurface.cs') -Raw -Encoding UTF8
$harness = @'
public static class SafeHubDropIntegrationTest {
  public static string RunOle() {
    using (var owner = new System.Windows.Forms.Form()) {
      var input = new PendingInput();
      var output = new System.IO.StringWriter();
      using (var surface = (System.Windows.Forms.Form)System.Activator.CreateInstance(typeof(SafeHubDropSurface),
        System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance, null,
        new object[] { owner.Handle, input, output, true }, null)) {
        try {
          if (surface.Opacity <= 0 || surface.Opacity > 0.01) throw new System.Exception("The native receiver must leave the visible field to Chromium while retaining mouse hit testing");
          var queue = (System.Collections.Concurrent.ConcurrentQueue<string>)typeof(SafeHubDropSurface).GetField("commands", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).GetValue(surface);
          queue.Enqueue("{\"enabled\":true,\"x\":1,\"y\":10,\"width\":300,\"height\":70}");
          queue.Enqueue("{\"enabled\":true,\"x\":1,\"y\":40,\"width\":300,\"height\":70}");
          queue.Enqueue("{\"enabled\":true,\"x\":1,\"y\":90,\"width\":300,\"height\":70}");
          typeof(SafeHubDropSurface).GetMethod("DrainCommands", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(surface, null);
          var latest = (System.Drawing.Rectangle)typeof(SafeHubDropSurface).GetField("requested", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).GetValue(surface);
          if (latest.Y != 90 || !queue.IsEmpty) throw new System.Exception("Queued scroll positions must collapse to the latest position");
          typeof(SafeHubDropSurface).GetMethod("UpdateSurface", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(surface,
            new object[] { new System.Collections.Generic.Dictionary<string, object> { { "enabled", true }, { "x", 1 }, { "y", 1 }, { "width", 300 }, { "height", 70 } } });
          if (output.ToString().Contains("\"type\":\"positioned\"")) throw new System.Exception("A hidden target must not report that it is ready to receive pointer drops");
          var data = new System.Windows.Forms.DataObject();
          data.SetData(System.Windows.Forms.DataFormats.FileDrop, new string[] { "C:\\ole-one.zip", "C:\\ole-two.txt" });
          var args = new System.Windows.Forms.DragEventArgs(data, 0, 0, 0, System.Windows.Forms.DragDropEffects.Copy, System.Windows.Forms.DragDropEffects.None);
          typeof(System.Windows.Forms.Control).GetMethod("OnDragEnter", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(surface, new object[] { args });
          if (args.Effect != System.Windows.Forms.DragDropEffects.Copy) throw new System.Exception("OLE drag was rejected");
          typeof(System.Windows.Forms.Control).GetMethod("OnDragDrop", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(surface, new object[] { args });
          if (!output.ToString().Contains("ole-one.zip") || !output.ToString().Contains("ole-two.txt")) throw new System.Exception("OLE file list not forwarded");
          return "PASS: OLE file drag accepts Copy and forwards both file paths without opening files.";
        } finally { input.Release.Set(); }
      }
    }
  }
  static string ReadLineWithPump(System.Diagnostics.Process process) {
    var pending = process.StandardOutput.ReadLineAsync();
    var deadline = System.DateTime.UtcNow.AddSeconds(15);
    while (!pending.IsCompleted && System.DateTime.UtcNow < deadline) {
      System.Windows.Forms.Application.DoEvents(); System.Threading.Thread.Sleep(10);
    }
    if (!pending.IsCompleted) throw new System.Exception("Production helper timed out");
    return pending.Result;
  }
  public static string RunProcess(string script) {
    using (var parent = new System.Windows.Forms.Form()) {
      var info = new System.Diagnostics.ProcessStartInfo("powershell.exe", "-NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File \"" + script + "\" -ParentHandle " + parent.Handle.ToInt64());
      info.UseShellExecute = false; info.CreateNoWindow = true;
      info.RedirectStandardInput = true; info.RedirectStandardOutput = true; info.RedirectStandardError = true;
      info.StandardOutputEncoding = System.Text.Encoding.UTF8;
      using (var process = System.Diagnostics.Process.Start(info)) {
        try {
          string ready = ReadLineWithPump(process);
          if (ready == null || !ready.Contains("ready")) throw new System.Exception("Helper startup failed: " + ready + " " + process.StandardError.ReadToEnd());
          process.StandardInput.WriteLine("{\"enabled\":true,\"x\":0,\"y\":0,\"width\":300,\"height\":80}");
          process.StandardInput.Flush();
          string placed = ReadLineWithPump(process);
          if (placed == null || !placed.Contains("positioned")) throw new System.Exception("Helper did not position child: " + placed);
          process.StandardInput.WriteLine("{\"enabled\":false}"); process.StandardInput.Flush();
          return "PASS: production PowerShell helper starts via redirected pipes and positions the native child in a hidden parent.";
        } finally { if (!process.HasExited) process.Kill(); }
      }
    }
  }
  sealed class PendingInput : System.IO.TextReader {
    public readonly System.Threading.ManualResetEvent Release = new System.Threading.ManualResetEvent(false);
    public override string ReadLine() { Release.WaitOne(); return null; }
  }
  [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern System.IntPtr GlobalAlloc(uint flags, System.UIntPtr size);
  [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern System.IntPtr GlobalLock(System.IntPtr value);
  [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern bool GlobalUnlock(System.IntPtr value);
  [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern System.IntPtr GlobalFree(System.IntPtr value);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool PostMessage(System.IntPtr hwnd, uint message, System.IntPtr wparam, System.IntPtr lparam);
  public static string Run() {
    var original = System.Console.Out;
    var output = new System.IO.StringWriter();
    var originalInput = System.Console.In;
    var input = new PendingInput();
    var owner = new System.Windows.Forms.Form();
    System.Windows.Forms.Form surface = null;
    System.IntPtr memory = System.IntPtr.Zero;
    bool transferred = false;
    try {
      System.IntPtr hwnd = owner.Handle; // hidden parent; never shown
      System.Console.SetOut(output);
      System.Console.SetIn(input);
      surface = (System.Windows.Forms.Form)System.Activator.CreateInstance(typeof(SafeHubDropSurface),
        System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance, null, new object[] { hwnd }, null);
      var update = typeof(SafeHubDropSurface).GetMethod("UpdateSurface", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
      update.Invoke(surface, new object[] { new System.Collections.Generic.Dictionary<string, object> {
        { "enabled", true }, { "x", 0 }, { "y", 0 }, { "width", 300 }, { "height", 80 }
      }});
      byte[] text = System.Text.Encoding.Unicode.GetBytes("C:\\simulated-one.zip\0C:\\simulated-two.txt\0\0");
      memory = GlobalAlloc(0x42, new System.UIntPtr((uint)(20 + text.Length)));
      System.IntPtr pointer = GlobalLock(memory);
      System.Runtime.InteropServices.Marshal.WriteInt32(pointer, 0, 20);
      System.Runtime.InteropServices.Marshal.WriteInt32(pointer, 16, 1);
      System.Runtime.InteropServices.Marshal.Copy(text, 0, System.IntPtr.Add(pointer, 20), text.Length);
      GlobalUnlock(memory);
      if (!PostMessage(surface.Handle, 0x233, memory, System.IntPtr.Zero)) throw new System.Exception("Failed to post native drop");
      transferred = true;
      System.Windows.Forms.Application.DoEvents();
      string result = output.ToString();
      if (!result.Contains("simulated-one.zip") || !result.Contains("simulated-two.txt")) throw new System.Exception("Native dropped paths not received: " + result);
      update.Invoke(surface, new object[] { new System.Collections.Generic.Dictionary<string, object> { { "enabled", false } } });
      return "PASS: native WM_DROPFILES received both simulated paths; child target hides correctly.";
    } finally {
      System.Console.SetOut(original);
      input.Release.Set();
      System.Console.SetIn(originalInput);
      if (surface != null) surface.Dispose();
      owner.Dispose();
      if (!transferred && memory != System.IntPtr.Zero) GlobalFree(memory);
    }
  }
}
'@
Add-Type -TypeDefinition ($productionSource + "`n" + $harness) -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions
[SafeHubDropIntegrationTest]::Run()
[SafeHubDropIntegrationTest]::RunProcess((Join-Path $PSScriptRoot '../electron/services/nativeDropSurface.ps1'))
[SafeHubDropIntegrationTest]::RunOle()
