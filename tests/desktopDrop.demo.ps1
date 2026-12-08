param([string]$ResultPath = (Join-Path $PSScriptRoot 'desktop-drop-result.json'), [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../electron/services/nativeDropSurface.cs') -Raw -Encoding UTF8
$testHost = @'
public sealed class SafeHubDesktopDropTest : System.Windows.Forms.Form {
  [System.STAThread] public static void Main(string[] args) { Run(args[0], args[1]); }
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(System.IntPtr window, int command);
  [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError=true)] static extern System.IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError=true)] static extern bool SetThreadDesktop(System.IntPtr desktop);
  bool displayPending = true;
  readonly System.Net.Sockets.TcpListener server;
  readonly System.IAsyncResult accept;
  readonly string token, resultPath;
  readonly System.Windows.Forms.Label label = new System.Windows.Forms.Label();
  readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
  System.Net.Sockets.TcpClient connection;
  System.IO.StreamReader reader;
  System.IO.StreamWriter writer;
  System.Threading.Tasks.Task<string> pending;
  bool authenticated, receiverElevated = true;
  readonly System.Web.Script.Serialization.JavaScriptSerializer json = new System.Web.Script.Serialization.JavaScriptSerializer();
  public SafeHubDesktopDropTest(string script, string result) {
    if (!new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent()).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator)) throw new System.Exception("The test host must be elevated.");
    resultPath = result;
    Text = "SafeHub - Teste de arrastar arquivos (ADMINISTRADOR)";
    Width = 850; Height = 310; StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
    BackColor = System.Drawing.Color.FromArgb(22,30,46); ForeColor = System.Drawing.Color.White;
    label.AutoSize = false; label.SetBounds(20,20,790,90); label.Font = new System.Drawing.Font("Segoe UI", 11);
    label.Text = "Teste de recepção de arquivos. O painel principal está elevado.\r\nA área tracejada será executada como usuário padrão.\r\nNenhum arquivo será aberto, executado ou analisado.";
    Controls.Add(label);
    byte[] secret = new byte[32]; using (var rng = System.Security.Cryptography.RandomNumberGenerator.Create()) rng.GetBytes(secret);
    token = System.BitConverter.ToString(secret).Replace("-", "").ToLowerInvariant();
    server = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0); server.Start();
    accept = server.BeginAcceptTcpClient(null, null);
    uint pid = SafeHubDropLauncher.Launch(script, Handle.ToInt64(), ((System.Net.IPEndPoint)server.LocalEndpoint).Port, token);
    timer.Interval = 40;
    timer.Tick += delegate { Pump(); };
    timer.Start();
    System.IO.File.WriteAllText(resultPath, json.Serialize(new { state = "starting", parentElevated = true, receiverPid = pid }));
  }
  void Pump() {
    try {
      if (displayPending) { displayPending = false; ShowWindow(Handle, 5); }
      if (connection == null) {
        if (!accept.IsCompleted) return;
        connection = server.EndAcceptTcpClient(accept); server.Stop();
        reader = new System.IO.StreamReader(connection.GetStream(), new System.Text.UTF8Encoding(false));
        writer = new System.IO.StreamWriter(connection.GetStream(), new System.Text.UTF8Encoding(false)); writer.AutoFlush = true;
        pending = reader.ReadLineAsync();
      }
      if (!pending.IsCompleted) return;
      string line = pending.Result;
      if (line == null) { timer.Stop(); return; }
      pending = reader.ReadLineAsync();
      var value = json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(line);
      if (!authenticated) {
        if (!value.ContainsKey("token") || (string)value["token"] != token) throw new System.Exception("Invalid session token");
        authenticated = true; return;
      }
      string type = (string)value["type"];
      if (type == "ready") {
        receiverElevated = (bool)value["elevated"];
        if (receiverElevated) throw new System.Exception("Receiver is elevated");
        writer.WriteLine("{\"enabled\":true,\"x\":20,\"y\":125,\"width\":790,\"height\":100}");
        System.IO.File.WriteAllText(resultPath, json.Serialize(new { state = "ready", parentElevated = true, receiverElevated = receiverElevated, receiverInfo = value, parentProcess = System.Diagnostics.Process.GetCurrentProcess().Id }));
      } else if (type == "files") {
        label.Text = "SUCESSO: arquivos recebidos do Explorador normal.\r\nO painel principal permaneceu como administrador.\r\nNenhum arquivo foi aberto ou analisado.";
        System.IO.File.WriteAllText(resultPath, json.Serialize(new { state = "received", parentElevated = true, receiverElevated = receiverElevated, files = value["files"] }));
      } else if (type == "error") throw new System.Exception((string)value["message"]);
    } catch (System.Exception error) {
      timer.Stop(); label.Text = "Falha no teste: " + error.Message;
      System.IO.File.WriteAllText(resultPath, json.Serialize(new { state = "error", message = error.Message }));
    }
  }
  protected override void Dispose(bool disposing) {
    if (disposing) { timer.Stop(); timer.Dispose(); if (connection != null) connection.Close(); server.Stop(); }
    base.Dispose(disposing);
  }
  [System.STAThread] public static void Run(string script, string result) {
    var desktop = OpenInputDesktop(0, false, 0x10000000);
    if (desktop == System.IntPtr.Zero || !SetThreadDesktop(desktop)) throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());
    System.Windows.Forms.Application.EnableVisualStyles();
    using (var form = new SafeHubDesktopDropTest(script, result)) System.Windows.Forms.Application.Run(form);
  }
}
'@
if ($BuildOnly) {
    $testDirectory = Join-Path $PSScriptRoot '.desktop-drop'
    New-Item -ItemType Directory -Path $testDirectory -Force | Out-Null
    Add-Type -TypeDefinition ($source + "`n" + $testHost) -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions -OutputAssembly (Join-Path $testDirectory 'SafeHubDropTest.exe') -OutputType WindowsApplication
} else {
    Add-Type -TypeDefinition ($source + "`n" + $testHost) -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions
    [SafeHubDesktopDropTest]::Run((Join-Path $PSScriptRoot '../electron/services/nativeDropSurface.ps1'), $ResultPath)
}
