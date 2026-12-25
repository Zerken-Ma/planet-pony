using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Text;
using System.Reflection;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle("PathPony")]
[assembly: AssemblyDescription("四平台运营与视频工作台")]
[assembly: AssemblyProduct("PathPony")]
[assembly: AssemblyVersion("3.0.0.0")]
[assembly: AssemblyFileVersion("3.0.0.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
namespace ArkDesktop {
 static class Entry {
  public static string Root=AppDomain.CurrentDomain.BaseDirectory;
  public static string Lib=Path.Combine(Root,"app");
  public static string Tag;
  [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
  [DllImport("user32.dll")]static extern bool SetProcessDPIAware();
  [STAThread]static void Main(){
   AppDomain.CurrentDomain.AssemblyResolve+=delegate(object sender,ResolveEventArgs a){
    var n=new AssemblyName(a.Name).Name;
    if(n!="Microsoft.Web.WebView2.Core" && n!="Microsoft.Web.WebView2.WinForms")return null;
    return Assembly.LoadFrom(Path.Combine(Lib,n+".dll"));
   };
   try {
    using(var sha=SHA256.Create()) Tag=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(Root.ToLowerInvariant()))).Replace("-","").Substring(0,20);
    try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{SetProcessDPIAware();}
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    bool created;
    using(var first=new Mutex(true,@"Local\ArkApplication-"+Tag,out created)){
     using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\ArkActivate-"+Tag)){
      if(!created){signal.Set();return;}
      try {Launch(signal);}finally{first.ReleaseMutex();}
     }
    }
   } catch(Exception ex){MessageBox.Show("无法启动PathPony。请完整解压程序并确认文件夹可写。\n"+ex.GetType().Name,"PathPony",MessageBoxButtons.OK,MessageBoxIcon.Error);}
  }
  [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
  static void Launch(EventWaitHandle activate){Application.Run(new Workspace(activate));}
 }
 sealed class Lifetime:IDisposable {
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern IntPtr CreateJobObject(IntPtr a,string n);
  [DllImport("kernel32.dll")]static extern bool AssignProcessToJobObject(IntPtr j,IntPtr p);
  [DllImport("kernel32.dll")]static extern bool SetInformationJobObject(IntPtr j,int cls,IntPtr p,uint n);
  [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr j);
  IntPtr handle;
  public Lifetime(){
   handle=CreateJobObject(IntPtr.Zero,null);
   if(handle==IntPtr.Zero)throw new InvalidOperationException("无法管理本机进程");
   var info=Marshal.AllocHGlobal(144);
   try {
    Marshal.Copy(new byte[144],0,info,144);
    Marshal.WriteInt32(info,16,0x2000);
    if(!SetInformationJobObject(handle,9,info,144))throw new InvalidOperationException("进程管理失败");
   }finally{Marshal.FreeHGlobal(info);}
  }
  public void Add(Process p){if(!AssignProcessToJobObject(handle,p.Handle)){p.Kill();throw new InvalidOperationException("进程未接入工作台");}}
  public void Dispose(){if(handle!=IntPtr.Zero)CloseHandle(handle);handle=IntPtr.Zero;}
 }
 sealed class Workspace:Form {
  readonly WebView2 view=new WebView2();
  readonly Label state=new Label();
  readonly EventWaitHandle signal;
  readonly System.Windows.Forms.Timer activate=new System.Windows.Forms.Timer();
  readonly NotifyIcon tray=new NotifyIcon();
  readonly ContextMenuStrip trayMenu=new ContextMenuStrip();
  FormWindowState restoreState=FormWindowState.Maximized;
  readonly Lifetime job=new Lifetime();
  Process worker;
  bool closing,allow,ready;
  string origin="";
  readonly string windowId=Guid.NewGuid().ToString("N");
  int downloads;
  [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr w);
  public Workspace(EventWaitHandle activateSignal){
   signal=activateSignal;Text="PathPony · 运营工作台";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
   BackColor=Color.FromArgb(222,243,244);MinimumSize=new Size(900,580);
   var bounds=Screen.PrimaryScreen.WorkingArea;
   Size=new Size(Math.Min(1540,bounds.Width),Math.Min(980,bounds.Height));
   StartPosition=FormStartPosition.CenterScreen;WindowState=FormWindowState.Maximized;
   state.Text="PathPony正在打开本机工作空间…";state.Font=new Font("Microsoft YaHei UI",14);
   state.TextAlign=ContentAlignment.MiddleCenter;state.ForeColor=Color.FromArgb(19,59,76);
   state.Dock=DockStyle.Fill;view.Dock=DockStyle.Fill;view.Visible=false;
   Controls.Add(view);Controls.Add(state);state.BringToFront();
   tray.Icon=Icon;
   tray.Text="PathPony · 双击打开，右键退出";
   tray.ContextMenuStrip=trayMenu;
   trayMenu.Items.Add("打开PathPony",null,delegate{RestoreWorkspace();});
   trayMenu.Items.Add("退出PathPony",null,delegate{
    if(closing)return;
    RestoreWorkspace();
    Close(); // Run the same pending work and unsaved changes checks as the title bar.
   });
   tray.MouseDoubleClick+=delegate(object sender,MouseEventArgs e){if(e.Button==MouseButtons.Left)RestoreWorkspace();};
   Resize+=delegate{
    if(WindowState!=FormWindowState.Minimized){restoreState=WindowState;return;}
    // Let Windows finish its minimize transition before removing the taskbar button.
    if(Visible&&!closing&&IsHandleCreated)BeginInvoke(new Action(MinimizeToTray));
   };
   activate.Interval=250;activate.Tick+=delegate{if(signal.WaitOne(0))RestoreWorkspace();};
   Shown+=async delegate{activate.Start();await StartApp();};
   FormClosing+=OnClosingApp;
   FormClosed+=delegate{activate.Stop();activate.Dispose();tray.Visible=false;tray.Dispose();trayMenu.Dispose();view.Dispose();StopWorker();};
  }
  void MinimizeToTray(){
   if(closing||IsDisposed||!Visible||WindowState!=FormWindowState.Minimized||tray.Icon==null)return;
   tray.Visible=true;
   Hide();
  }
  void RestoreWorkspace(){
   if(closing||IsDisposed)return;
   if(!Visible)Show();
   if(WindowState==FormWindowState.Minimized)WindowState=restoreState;
   tray.Visible=false;
   Activate();SetForegroundWindow(Handle);
   if(ready)view.Focus();
  }
  void StopWorker(){
   job.Dispose();
   if(worker!=null){try{if(!worker.WaitForExit(1200))worker.Kill();}catch{}worker.Dispose();worker=null;}
  }
  // User-initiated links to public profiles and individual posts only.
  internal static bool PublicLink(string value){
   Uri u;
   if(String.IsNullOrWhiteSpace(value)||value.Length>1700||!Uri.TryCreate(value,UriKind.Absolute,out u)
      ||u.Scheme!="https"||!u.IsDefaultPort||!String.IsNullOrEmpty(u.UserInfo)||u.Fragment!=""||
      value.IndexOfAny(new[]{'\\','"','\r','\n',' '})>=0)return false;
   string path=Uri.UnescapeDataString(u.AbsolutePath);
   // Only exact public trend paths and publisher references. Never run arbitrary search URLs.
   if(u.Host=="www.gettktrends.com" && u.Query=="")
      return System.Text.RegularExpressions.Regex.IsMatch(path,@"^/tiktok-trends/(?:us|uk|ca|au|de|fr|es|it|br|mx|in|jp)\z");
   if(u.Host=="sourcevine.io" && u.Query=="")
      return System.Text.RegularExpressions.Regex.IsMatch(path,@"^/tools/tiktok-trending-hashtags/[a-z-]{2,25}/\z");
   if(u.Host=="slashloop.dev")return path=="/tools/tiktok-trends-today/"&&u.Query=="";
   if(u.Host=="trends24.in")return u.Query==""&&System.Text.RegularExpressions.Regex.IsMatch(path,@"^/[a-z-]{2,25}/\z");
   if(u.Host=="kworb.net")return u.Query==""&&System.Text.RegularExpressions.Regex.IsMatch(path,@"^/youtube/trending/[a-z]{2}\.html\z");
   if(u.Host=="superkreator.ai")return path=="/trending"&&u.Query=="";
   if(u.Host=="docs.tikhub.io")return u.Query==""&&System.Text.RegularExpressions.Regex.IsMatch(path,@"^/(?:357828842|499417119|219522633|419083076|419083056|419083095)e0\z");
   if(u.Host=="api.open-meteo.com")return path=="/v1/forecast"&&System.Text.RegularExpressions.Regex.IsMatch(u.Query,@"^\?latitude=-?\d{1,2}\.\d{1,3}&longitude=-?\d{1,3}\.\d{1,3}&current=temperature_2m,wind_speed_10m,weather_code&timezone=UTC\z");
   if(((u.Host=="x.com"||u.Host=="www.tiktok.com")&&path=="/search")||(u.Host=="www.instagram.com"&&path=="/explore/search/keyword/")||(u.Host=="www.youtube.com"&&path=="/results")){
    string prefix=u.Host=="www.youtube.com"?"?search_query=":"?q=";
    if(!u.Query.StartsWith(prefix,StringComparison.Ordinal))return false;
    string term=u.Query.Substring(prefix.Length);
    return System.Text.RegularExpressions.Regex.IsMatch(term,@"^(?:[a-zA-Z0-9._~-]|%[A-Fa-f0-9]{2}){1,780}\z")
      &&!System.Text.RegularExpressions.Regex.IsMatch(Uri.UnescapeDataString(term),@"[\x00-\x1F\x7f<>\\]");
   }
   if(u.Host=="trends.google.com")return path=="/trending"&&System.Text.RegularExpressions.Regex.IsMatch(u.Query,@"^\?geo=[A-Z]{2}\z");
   if(u.Host=="news.google.com")
      return System.Text.RegularExpressions.Regex.IsMatch(u.AbsolutePath,@"^/rss/articles/[A-Za-z0-9_-]{12,1550}\z")
       &&System.Text.RegularExpressions.Regex.IsMatch(u.Query,@"^(?:\?oc=[0-9]+)?\z");
   if(u.Host=="www.bing.com")return path=="/news/search"&&System.Text.RegularExpressions.Regex.IsMatch(u.Query,@"^\?q=(?:[A-Za-z0-9_.~-]|%[A-Fa-f0-9]{2}){1,750}\z");
   if(u.Host=="www.tiktok.com" && path.StartsWith("/tag/"))
      return u.Query=="" && System.Text.RegularExpressions.Regex.IsMatch(path,@"^/tag/[\p{L}\p{M}\p{N}_]{1,80}\z");
   string pattern=null;
   if(u.Host=="www.youtube.com"&&path=="/watch")
      return System.Text.RegularExpressions.Regex.IsMatch(u.Query,@"^\?v=[A-Za-z0-9_-]{11}\z");
   if(!String.IsNullOrEmpty(u.Query))return false;
   switch(u.Host){
    case "www.youtube.com":pattern=@"^/(?:channel/UC[A-Za-z0-9_-]{22}|@[\w.·-]{1,100}|shorts/[A-Za-z0-9_-]{11})\z";break;
    case "www.tiktok.com":pattern=@"^/@[\w.·-]{1,100}(?:/video/[0-9]{1,28})?\z";break;
    case "www.instagram.com":pattern=@"^/(?:[\w.·-]{1,100}|(?:p|reel|reels)/[A-Za-z0-9_-]{1,48})/\z";break;
    case "x.com":pattern=@"^/[\w.·-]{1,100}(?:/status/[0-9]{1,28})?\z";break;
   }
   return pattern!=null && System.Text.RegularExpressions.Regex.IsMatch(path,pattern);
  }
  bool Local(string value){
   Uri u;
   return Uri.TryCreate(value,UriKind.Absolute,out u) && u.Scheme=="http" && u.GetLeftPart(UriPartial.Authority)==origin;
  }
  void Failure(string text){
   if(IsDisposed||closing)return;
   state.Text=text;state.Visible=true;state.BringToFront();view.Visible=false;ready=false;
  }
  async Task StartApp(){
   try {
    var start=new ProcessStartInfo(Path.Combine(Entry.Lib,@"TD\runtime\python\python.exe"),"-B -X utf8 workbench\\run.py");
    start.WorkingDirectory=Entry.Lib;start.CreateNoWindow=true;start.UseShellExecute=false;
    start.RedirectStandardOutput=true;start.RedirectStandardError=true;
    start.StandardOutputEncoding=Encoding.UTF8;
    start.EnvironmentVariables["ARK_WINDOW"]=windowId;
    foreach(var key in new[]{"PYTHONHOME","PYTHONPATH","TK_DEDUP_PORTAL_SECRET","TK_DEDUP_BASE_PATH","TK_DEDUP_FRAME_ANCESTORS"})start.EnvironmentVariables.Remove(key);
    foreach(string k in new[]{"PYTHONHOME","PYTHONPATH","TK_DEDUP_BASE_PATH","TK_DEDUP_PORTAL_SECRET","TK_DEDUP_FRAME_ANCESTORS","TK_DEDUP_SHARED_KEY_FILE"})start.EnvironmentVariables.Remove(k);
    start.EnvironmentVariables["TK_DEDUP_NO_BROWSER"]="1";start.EnvironmentVariables["PYTHONUTF8"]="1";
    start.EnvironmentVariables["PATH"]=Path.Combine(Entry.Lib,@"TD\runtime\ffmpeg")+";"+Environment.GetEnvironmentVariable("PATH");
    worker=new Process{StartInfo=start,EnableRaisingEvents=true};
    worker.Exited+=delegate{if(IsHandleCreated&&!closing)try{BeginInvoke(new Action(()=>Failure("本机服务已停止。请退出PathPony后重新打开。")));}catch{}};
    var live=new TaskCompletionSource<string>();
    worker.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){
     if(e.Data==null)return;
     var loc=e.Data.IndexOf("http://127.0.0.1:",StringComparison.Ordinal);
     if(loc>=0)live.TrySetResult(e.Data.Substring(loc).Trim());
    };
    worker.ErrorDataReceived+=delegate{};worker.Start();job.Add(worker);worker.BeginOutputReadLine();worker.BeginErrorReadLine();
    CoreWebView2Environment.SetLoaderDllFolderPath(Entry.Lib);
    var profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PlanetPony",Entry.Tag);
    var env=await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions("--disable-background-networking --disable-component-update --no-first-run"));
    if(closing)return;
    await view.EnsureCoreWebView2Async(env);
    if(closing)return;
    if(await Task.WhenAny(live.Task,Task.Delay(24000))!=live.Task){Failure("启动服务超时。请确认文件完整且目录可写，关闭后重新启动。");return;}
    var url=await live.Task;
    var addr=new Uri(url);if(addr.Host!="127.0.0.1"||addr.Scheme!="http")throw new InvalidOperationException();
    origin=addr.GetLeftPart(UriPartial.Authority);
    var web=view.CoreWebView2;
    web.Settings.IsStatusBarEnabled=false;web.Settings.AreDevToolsEnabled=false;
    web.Settings.AreHostObjectsAllowed=false;web.Settings.IsWebMessageEnabled=false;
    web.Settings.IsPasswordAutosaveEnabled=false;web.Settings.IsGeneralAutofillEnabled=false;
    web.NavigationStarting+=delegate(object sender,CoreWebView2NavigationStartingEventArgs e){if(!Local(e.Uri))e.Cancel=true;};
    web.NewWindowRequested+=delegate(object sender,CoreWebView2NewWindowRequestedEventArgs e){e.Handled=true;
      if(Local(e.Uri)){web.Navigate(e.Uri);return;}
      if(!e.IsUserInitiated||!Local(web.Source)||!PublicLink(e.Uri))return;
      try{Process.Start(new ProcessStartInfo(e.Uri){UseShellExecute=true});}
      catch{MessageBox.Show(this,"请先在 Windows 设置默认浏览器，再重新打开链接。","PathPony");}};
    web.DownloadStarting+=delegate(object sender,CoreWebView2DownloadStartingEventArgs e){
     var operation=e.DownloadOperation;
     if(!Local(operation.Uri)&&!operation.Uri.StartsWith("blob:"+origin+"/",StringComparison.Ordinal)){e.Cancel=true;return;}
     downloads++;
     operation.StateChanged+=delegate{if(operation.State!=CoreWebView2DownloadState.InProgress)downloads=Math.Max(0,downloads-1);};
    };
    web.NavigationCompleted+=delegate(object sender,CoreWebView2NavigationCompletedEventArgs e){
     if(!e.IsSuccess){Failure("PathPony窗口加载失败，请关闭并重新打开。");return;}
     state.Visible=false;view.Visible=true;view.BringToFront();view.Focus();ready=true;
    };
    web.ProcessFailed+=delegate(object sender,CoreWebView2ProcessFailedEventArgs e){
     if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited)Failure("界面进程已退出。请重新打开PathPony。");
    };
    web.Navigate(url);
   }catch(WebView2RuntimeNotFoundException){Failure("本机缺少 Microsoft Edge WebView2 运行时。请安装后重新启动PathPony。");}
    catch(Exception ex){Failure("PathPony启动失败，请确认解压目录完整并可写。\n"+ex.GetType().Name+" · "+ex.HResult.ToString("X"));}
  }
  async Task<bool> CheckWorker(){
   try {
    var req=(HttpWebRequest)WebRequest.Create(origin+"/desktop-state");
    req.Proxy=null;req.KeepAlive=false;req.AllowAutoRedirect=false;
    req.Headers["X-Ark-Window"]=windowId;
    using(var reply=(HttpWebResponse)await req.GetResponseAsync()){
     return reply.StatusCode!=HttpStatusCode.NoContent;
    }
   }catch{return true;}
  }
  async void OnClosingApp(object sender,FormClosingEventArgs e){
   if(allow||!ready||e.CloseReason==CloseReason.WindowsShutDown){closing=true;return;}
   e.Cancel=true;if(closing)return;
   closing=true;
   bool busy=downloads>0;
   try{
    var status=CheckWorker();
    var check=view.CoreWebView2.ExecuteScriptAsync("Boolean(window.arkBusy && window.arkBusy())");
    if(await Task.WhenAny(check,Task.Delay(1600))==check)busy=busy||await check=="true";else busy=true;
    if(await Task.WhenAny(status,Task.Delay(1600))==status)busy=busy||await status;else busy=true;
   }catch{busy=true;}
   if(busy && MessageBox.Show(this,"仍有任务在处理或修改尚未保存。退出会中断处理，确定退出？","退出PathPony",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){closing=false;return;}
   allow=true;BeginInvoke(new Action(Close));
  }
 }
}
