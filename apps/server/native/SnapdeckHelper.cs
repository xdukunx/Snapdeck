// Snapdeck Windows helper.
//
// A tiny long-running process the Node server talks to over stdin/stdout,
// one request per line: "<id>\t<cmd>\t<arg>..." -> "<id>\tok\t<payload>" or
// "<id>\terr\t<message>". Compiled on first start with the csc.exe that ships
// with .NET Framework 4.x (C# 5), so no third-party binaries are needed.
//
// Commands
//   ping                 -> pong
//   vol.get              -> "<0..100>|<0|1>"   default playback device
//   vol.set   <0..1>     -> ok
//   mute.set  <0|1>      -> ok
//   keys      <vk,vk,..> -> ok                 press in order, release in reverse
//   lock                 -> ok                 LockWorkStation (Win+L cannot be injected)
//   fg                   -> "<pid>\t<process>\t<title>"
//   focus     <name,..>  -> "1" focused, "0" not running
//   win       <min|max|restore> -> ok          acts on the foreground window
//   running   <name,..>  -> "1" if any of the processes is running
//   haswin    <title>    -> "1" if a visible window has exactly this title
//   park      <title> <w> <h> -> "WxH"         exact client size, moved off-screen, not activated

using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Snapdeck
{
    // ---------- Core Audio ----------

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorCom { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int GetChannelCount(out uint count);
        [PreserveSig] int SetMasterVolumeLevel(float levelDb, ref Guid ctx);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolumeLevel(out float levelDb);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(uint channel, float levelDb, ref Guid ctx);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
        [PreserveSig] int GetChannelVolumeLevel(uint channel, out float levelDb);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    static class Audio
    {
        const int eRender = 0;
        const int eMultimedia = 1;
        const int CLSCTX_ALL = 23;
        static Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        static Guid Ctx = Guid.NewGuid();

        // Re-resolved on every call so a changed default device (headset plugged in) is picked up.
        static IAudioEndpointVolume Endpoint()
        {
            IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            IMMDevice dev;
            Check(en.GetDefaultAudioEndpoint(eRender, eMultimedia, out dev), "no default playback device");
            object o;
            Check(dev.Activate(ref IID_IAudioEndpointVolume, CLSCTX_ALL, IntPtr.Zero, out o), "cannot open endpoint volume");
            return (IAudioEndpointVolume)o;
        }

        static void Check(int hr, string what)
        {
            if (hr != 0) throw new Exception(what + " (0x" + hr.ToString("X8") + ")");
        }

        public static string Get()
        {
            IAudioEndpointVolume ep = Endpoint();
            float level;
            bool mute;
            Check(ep.GetMasterVolumeLevelScalar(out level), "get volume");
            Check(ep.GetMute(out mute), "get mute");
            int pct = (int)Math.Round(level * 100f);
            return pct.ToString(CultureInfo.InvariantCulture) + "|" + (mute ? "1" : "0");
        }

        public static void SetLevel(float level)
        {
            if (level < 0f) level = 0f;
            if (level > 1f) level = 1f;
            Check(Endpoint().SetMasterVolumeLevelScalar(level, ref Ctx), "set volume");
        }

        public static void SetMute(bool mute)
        {
            Check(Endpoint().SetMute(mute, ref Ctx), "set mute");
        }
    }

    // ---------- Win32 ----------

    static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct INPUT { public uint type; public InputUnion U; }

        [StructLayout(LayoutKind.Explicit)]
        public struct InputUnion
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

        [StructLayout(LayoutKind.Sequential)]
        public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

        public const uint INPUT_KEYBOARD = 1;
        public const uint KEYEVENTF_EXTENDEDKEY = 0x1;
        public const uint KEYEVENTF_KEYUP = 0x2;

        [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("user32.dll")] public static extern bool LockWorkStation();
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
        [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        public const uint SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010;
        public const int SM_XVIRTUALSCREEN = 76;
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc proc, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);

        public const int SW_MAXIMIZE = 3;
        public const int SW_MINIMIZE = 6;
        public const int SW_RESTORE = 9;
    }

    static class Keys
    {
        static bool IsExtended(ushort vk)
        {
            switch (vk)
            {
                case 0x21: case 0x22: case 0x23: case 0x24: // PgUp PgDn End Home
                case 0x25: case 0x26: case 0x27: case 0x28: // arrows
                case 0x2D: case 0x2E:                       // Insert Delete
                case 0x5B: case 0x5C: case 0x5D:            // LWin RWin Apps
                case 0xA3: case 0xA5:                       // RCtrl RAlt
                case 0x6F: case 0x90: case 0x2C:            // Num/ NumLock PrintScreen
                    return true;
                default:
                    return vk >= 0xA6 && vk <= 0xB7; // browser + media keys
            }
        }

        static Native.INPUT Key(ushort vk, bool up)
        {
            Native.INPUT i = new Native.INPUT();
            i.type = Native.INPUT_KEYBOARD;
            i.U.ki.wVk = vk;
            i.U.ki.dwFlags = (up ? Native.KEYEVENTF_KEYUP : 0) | (IsExtended(vk) ? Native.KEYEVENTF_EXTENDEDKEY : 0);
            return i;
        }

        public static void Press(string list)
        {
            string[] parts = list.Split(',');
            ushort[] vks = new ushort[parts.Length];
            for (int i = 0; i < parts.Length; i++)
                vks[i] = (ushort)Convert.ToInt32(parts[i].Trim(), 16);

            Native.INPUT[] inputs = new Native.INPUT[vks.Length * 2];
            for (int i = 0; i < vks.Length; i++) inputs[i] = Key(vks[i], false);
            for (int i = 0; i < vks.Length; i++) inputs[vks.Length + i] = Key(vks[vks.Length - 1 - i], true);

            uint sent = Native.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
            if (sent != inputs.Length)
                throw new Exception("SendInput blocked (an elevated window may have focus)");
        }
    }

    static class Windows
    {
        static string Clean(string s)
        {
            return (s ?? "").Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
        }

        public static string Foreground()
        {
            IntPtr h = Native.GetForegroundWindow();
            if (h == IntPtr.Zero) return "0\t\t";
            uint pid;
            Native.GetWindowThreadProcessId(h, out pid);
            string name = "";
            try { name = Process.GetProcessById((int)pid).ProcessName; } catch { }
            StringBuilder sb = new StringBuilder(512);
            Native.GetWindowText(h, sb, sb.Capacity);
            return pid.ToString(CultureInfo.InvariantCulture) + "\t" + Clean(name) + "\t" + Clean(sb.ToString());
        }

        public static string Focus(string names)
        {
            foreach (string raw in names.Split(','))
            {
                string name = raw.Trim();
                if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name.Substring(0, name.Length - 4);
                if (name.Length == 0) continue;
                foreach (Process p in Process.GetProcessesByName(name))
                {
                    IntPtr h = p.MainWindowHandle;
                    if (h == IntPtr.Zero) continue;
                    if (Native.IsIconic(h)) Native.ShowWindow(h, Native.SW_RESTORE);
                    // Windows only lets the process that last received input change focus;
                    // a synthetic Alt tap makes us that process.
                    Native.keybd_event(0x12, 0, 0, UIntPtr.Zero);
                    Native.keybd_event(0x12, 0, Native.KEYEVENTF_KEYUP, UIntPtr.Zero);
                    Native.SetForegroundWindow(h);
                    return "1";
                }
            }
            return "0";
        }

        /// <summary>
        /// Gives a window an exact client size and moves it left of every monitor,
        /// without activating it. OBS keeps rendering projectors there and Windows
        /// Graphics Capture still reads them, so they stay out of the user's way.
        /// Returns the resulting client size "WxH".
        /// </summary>
        public static string Park(string title, int clientW, int clientH)
        {
            IntPtr h = Native.FindWindow(null, title);
            if (h == IntPtr.Zero) throw new Exception("no window titled " + title);
            int x = Native.GetSystemMetrics(Native.SM_XVIRTUALSCREEN) - clientW - 400;
            // Two passes: the first learns the frame size, the second corrects for it.
            for (int pass = 0; pass < 2; pass++)
            {
                Native.RECT wr, cr;
                Native.GetWindowRect(h, out wr);
                Native.GetClientRect(h, out cr);
                int frameW = (wr.Right - wr.Left) - (cr.Right - cr.Left);
                int frameH = (wr.Bottom - wr.Top) - (cr.Bottom - cr.Top);
                Native.SetWindowPos(h, IntPtr.Zero, x, 100, clientW + frameW, clientH + frameH, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
            }
            Native.RECT fin;
            Native.GetClientRect(h, out fin);
            return (fin.Right - fin.Left).ToString(CultureInfo.InvariantCulture) + "x" + (fin.Bottom - fin.Top).ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>"1" if a visible top-level window has exactly this title.</summary>
        public static string HasWindow(string title)
        {
            bool found = false;
            Native.EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                if (!Native.IsWindowVisible(h)) return true;
                StringBuilder sb = new StringBuilder(512);
                Native.GetWindowText(h, sb, sb.Capacity);
                if (sb.ToString() == title) { found = true; return false; }
                return true;
            }, IntPtr.Zero);
            return found ? "1" : "0";
        }

        public static string Running(string names)
        {
            foreach (string raw in names.Split(','))
            {
                string name = raw.Trim();
                if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name.Substring(0, name.Length - 4);
                if (name.Length > 0 && Process.GetProcessesByName(name).Length > 0) return "1";
            }
            return "0";
        }

        public static void Window(string op)
        {
            IntPtr h = Native.GetForegroundWindow();
            if (h == IntPtr.Zero) throw new Exception("no foreground window");
            int cmd = op == "min" ? Native.SW_MINIMIZE : op == "max" ? Native.SW_MAXIMIZE : Native.SW_RESTORE;
            Native.ShowWindow(h, cmd);
        }
    }

    static class Program
    {
        static string Run(string cmd, string[] a)
        {
            switch (cmd)
            {
                case "ping": return "pong";
                case "vol.get": return Audio.Get();
                case "vol.set": Audio.SetLevel(float.Parse(a[0], CultureInfo.InvariantCulture)); return "";
                case "mute.set": Audio.SetMute(a[0] == "1"); return "";
                case "keys": Keys.Press(a[0]); return "";
                case "lock": if (!Native.LockWorkStation()) throw new Exception("LockWorkStation failed"); return "";
                case "fg": return Windows.Foreground();
                case "focus": return Windows.Focus(a[0]);
                case "win": Windows.Window(a[0]); return "";
                case "running": return Windows.Running(a[0]);
                case "haswin": return Windows.HasWindow(a[0]);
                case "park": return Windows.Park(a[0], int.Parse(a[1], CultureInfo.InvariantCulture), int.Parse(a[2], CultureInfo.InvariantCulture));
                default: throw new Exception("unknown command " + cmd);
            }
        }

        [MTAThread]
        static int Main()
        {
            // Real pixels, not DPI-virtualised ones (displays scaled to 125% etc.):
            // per-monitor v2 where available, system-aware otherwise.
            try { if (!Native.SetProcessDpiAwarenessContext(new IntPtr(-4))) Native.SetProcessDPIAware(); }
            catch (EntryPointNotFoundException) { Native.SetProcessDPIAware(); }
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            TextWriter output = Console.Out;
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                if (line.Length == 0) continue;
                string[] parts = line.Split('\t');
                string id = parts[0];
                string cmd = parts.Length > 1 ? parts[1] : "";
                string[] args = new string[Math.Max(0, parts.Length - 2)];
                Array.Copy(parts, 2, args, 0, args.Length);
                string reply;
                try
                {
                    reply = id + "\tok\t" + Run(cmd, args);
                }
                catch (Exception ex)
                {
                    reply = id + "\terr\t" + ex.Message.Replace('\t', ' ').Replace('\n', ' ').Replace('\r', ' ');
                }
                output.WriteLine(reply);
                output.Flush();
            }
            return 0;
        }
    }
}
