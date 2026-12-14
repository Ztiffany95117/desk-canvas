using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Installer
{
    private const string Magic = "ICPKG001";
    private const string AppName = "无限画布";
    private const string ExeName = "InfiniteCanvas.exe";
    private const string KeyName = "InfiniteCanvas";

    private sealed class PayloadStream : Stream
    {
        private readonly FileStream inner;
        private readonly long start;
        private readonly long length;
        private long position;

        public PayloadStream(FileStream inner, long start, long length)
        {
            this.inner = inner;
            this.start = start;
            this.length = length;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } }

        public override long Position
        {
            get { return position; }
            set { position = Math.Max(0, Math.Min(value, length)); }
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            long left = length - position;
            if (left <= 0) return 0;
            inner.Position = start + position;
            int read = inner.Read(buffer, offset, (int)Math.Min(count, left));
            position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long next = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? position + offset : length + offset;
            Position = next;
            return position;
        }

        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }

        protected override void Dispose(bool disposing)
        {
            if (disposing) inner.Dispose();
            base.Dispose(disposing);
        }
    }

    private static void Log(string message)
    {
        foreach (string root in new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Path.GetTempPath(),
            AppDomain.CurrentDomain.BaseDirectory,
        })
        {
            try
            {
                File.AppendAllText(Path.Combine(root, "infinite-canvas-install.log"), DateTime.Now.ToString("HH:mm:ss.fff") + " " + message + "\r\n");
                return;
            }
            catch
            {
                // 换下一个目录。
            }
        }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        Log("start " + string.Join(" ", args));
        bool silent = false;
        string target = null;
        foreach (string arg in args)
        {
            if (arg.Equals("/S", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (arg.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) target = arg.Substring(3).Trim('"');
        }

        string dir = string.IsNullOrEmpty(target)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "InfiniteCanvas")
            : Path.GetFullPath(target);
        Log("dir " + dir);

        try
        {
            StopRunning();
            Directory.CreateDirectory(dir);
            Unzip(dir, silent);
            Log("unzipped");
            try
            {
                WriteUninstallScript(dir);
                CreateShortcuts(dir);
                WriteUninstallEntry(dir);
                Log("registered");
            }
            catch (Exception error)
            {
                Log("register failed " + error.GetType().Name);
            }

            if (silent) return;
            if (MessageBox.Show("安装完成，现在启动「" + AppName + "」吗？", AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(Path.Combine(dir, ExeName)) { WorkingDirectory = dir, UseShellExecute = true });
        }
        catch (Exception error)
        {
            Log("failed " + error);
            Environment.ExitCode = 1;
            MessageBox.Show("安装失败：" + error.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void StopRunning()
    {
        foreach (Process process in Process.GetProcessesByName("InfiniteCanvas"))
        {
            try
            {
                process.CloseMainWindow();
                if (!process.WaitForExit(3000)) process.Kill();
            }
            catch
            {
                // 进程可能已经在退出，忽略。
            }
        }
    }

    private static ZipArchive OpenPayload()
    {
        string self = Assembly.GetExecutingAssembly().Location;
        FileStream source = new FileStream(self, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        if (source.Length < 24) throw new InvalidDataException("安装包不完整");
        byte[] trailer = new byte[24];
        source.Seek(-24, SeekOrigin.End);
        source.Read(trailer, 0, 24);
        if (Encoding.ASCII.GetString(trailer, 16, 8) != Magic) throw new InvalidDataException("不是有效的安装包");
        long offset = BitConverter.ToInt64(trailer, 0);
        long length = BitConverter.ToInt64(trailer, 8);
        if (offset < 0 || length <= 0 || offset + length > source.Length) throw new InvalidDataException("安装包数据损坏");
        return new ZipArchive(new PayloadStream(source, offset, length), ZipArchiveMode.Read);
    }

    private static void Unzip(string dir, bool silent)
    {
        using (ZipArchive archive = OpenPayload())
        {
            if (silent)
            {
                Extract(archive, dir, _ => { });
                return;
            }
            int total = archive.Entries.Count;
            bool finished = false;
            using (Form window = new Form())
            {
                window.Text = AppName + " 安装";
                window.FormBorderStyle = FormBorderStyle.FixedDialog;
                window.StartPosition = FormStartPosition.CenterScreen;
                window.MaximizeBox = false;
                window.MinimizeBox = false;
                window.ClientSize = new Size(420, 120);
                window.TopMost = true;
                Label label = new Label { Text = "正在安装，请稍候…", AutoSize = true, Location = new Point(20, 24) };
                ProgressBar bar = new ProgressBar { Location = new Point(20, 56), Width = 380, Height = 18, Maximum = total };
                window.Controls.Add(label);
                window.Controls.Add(bar);
                window.Shown += (sender, e) =>
                {
                    ThreadPool.QueueUserWorkItem(_ =>
                    {
                        try
                        {
                            Extract(archive, dir, index =>
                            {
                                try { window.BeginInvoke(new Action(() => bar.Value = Math.Min(index, total))); }
                                catch { }
                            });
                            finished = true;
                            window.BeginInvoke(new Action(() => window.Close()));
                        }
                        catch (Exception error)
                        {
                            Log("extract failed " + error);
                            try
                            {
                                window.BeginInvoke(new Action(() =>
                                {
                                    window.Close();
                                    MessageBox.Show("安装失败：" + error.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                                }));
                            }
                            catch { }
                        }
                    });
                };
                Application.Run(window);
            }
            if (!finished) throw new OperationCanceledException("安装未完成");
        }
    }

    private static void Extract(ZipArchive archive, string dir, Action<int> progress)
    {
        string root = Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar);
        int index = 0;
        foreach (ZipArchiveEntry entry in archive.Entries)
        {
            index++;
            string target = Path.GetFullPath(Path.Combine(root, entry.FullName));
            if (!target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
            if (string.IsNullOrEmpty(entry.Name))
            {
                Directory.CreateDirectory(target);
            }
            else
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target, true);
            }
            if (index % 20 == 0) progress(index);
        }
        progress(index);
    }

    private static void WriteUninstallScript(string dir)
    {
        string script = string.Join("\r\n", new[]
        {
            "$ErrorActionPreference = 'SilentlyContinue'",
            "Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) '无限画布.lnk')",
            "Remove-Item (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs\\无限画布.lnk')",
            "Remove-Item 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\InfiniteCanvas' -Recurse",
            "$dir = Split-Path -Parent $MyInvocation.MyCommand.Path",
            "Start-Process -WindowStyle Hidden -FilePath 'cmd.exe' -ArgumentList ('/c timeout /t 2 >nul & rmdir /s /q \"' + $dir + '\"')",
        }) + "\r\n";
        File.WriteAllText(Path.Combine(dir, "uninstall.ps1"), script, new UTF8Encoding(true));
    }

    private static void CreateShortcuts(string dir)
    {
        string exe = Path.Combine(dir, ExeName);
        CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"), exe, dir);
        string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs");
        Directory.CreateDirectory(programs);
        CreateShortcut(Path.Combine(programs, AppName + ".lnk"), exe, dir);
    }

    private static void CreateShortcut(string link, string exe, string workdir)
    {
        Type type = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(type);
        object shortcut = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { link });
        Type s = shortcut.GetType();
        s.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { exe });
        s.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workdir });
        s.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { exe + ",0" });
        s.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { AppName });
        s.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
    }

    private static void WriteUninstallEntry(string dir)
    {
        string uninstall = Path.Combine(dir, "uninstall.ps1");
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + KeyName))
        {
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayIcon", Path.Combine(dir, ExeName));
            key.SetValue("DisplayVersion", "0.6.0");
            key.SetValue("InstallLocation", dir);
            key.SetValue("Publisher", "无限画布");
            key.SetValue("UninstallString", "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"" + uninstall + "\"");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }
}
