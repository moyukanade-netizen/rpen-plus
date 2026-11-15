// Standalone .NET Framework helper. File signals only; no console or network IO.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class NativeStartup {
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x,y; public POINT(int a,int b){x=a;y=b;} }
    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx,cy; public SIZE(int a,int b){cx=a;cy=b;} }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT monitor,work; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAPINFOHEADER { public uint size; public int width,height; public ushort planes,bitCount; public uint compression,sizeImage; public int xppm,yppm; public uint used,important; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAPINFO { public BITMAPINFOHEADER header; public uint color; }
    [StructLayout(LayoutKind.Sequential,Pack=1)] struct BLENDFUNCTION { public byte op,flags,alpha,format; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; public uint privateValue; }
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate IntPtr WindowProc(IntPtr hwnd,uint msg,UIntPtr wp,IntPtr lp);
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct WNDCLASSEX {
        public uint cbSize,style; public IntPtr proc; public int clsExtra,wndExtra; public IntPtr instance,icon,cursor,background;
        [MarshalAs(UnmanagedType.LPWStr)] public string menu;
        [MarshalAs(UnmanagedType.LPWStr)] public string name;
        public IntPtr smallIcon;
    }
    [DllImport("user32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool UnregisterClass(string name,IntPtr instance);
    [DllImport("user32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex,string cls,string title,uint style,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr hwnd,uint msg,UIntPtr wp,IntPtr lp);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int cmd);
    [DllImport("user32.dll",SetLastError=true)] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT pt);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT pt,uint flags);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor,ref MONITORINFO info);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd,IntPtr dc);
    [DllImport("user32.dll",SetLastError=true)] static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr dst,ref POINT dest,ref SIZE size,IntPtr src,ref POINT origin,uint key,ref BLENDFUNCTION blend,uint flags);
    [DllImport("user32.dll")] static extern bool PeekMessage(out MSG msg,IntPtr hwnd,uint min,uint max,uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("gdi32.dll",SetLastError=true)] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll",SetLastError=true)] static extern IntPtr CreateDIBSection(IntPtr dc,ref BITMAPINFO info,uint usage,out IntPtr bits,IntPtr section,uint offset);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    static readonly WindowProc proc=WndProc;
    static bool running;
    static IntPtr WndProc(IntPtr hwnd,uint msg,UIntPtr wp,IntPtr lp) {
        if(msg==0x0010){DestroyWindow(hwnd);return IntPtr.Zero;}
        if(msg==0x0002){running=false;return IntPtr.Zero;}
        if(msg==0x0084)return new IntPtr(-1);
        if(msg==0x0021)return new IntPtr(3); // MA_NOACTIVATE
        return DefWindowProc(hwnd,msg,wp,lp);
    }
    static void Check(bool ok,string action){if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error(),action);}
    static double Clamp(double v){return Math.Max(0,Math.Min(1,v));}
    static double Ease(double v){v=Clamp(v);return v*v*(3-2*v);}
    static double InOutCirc(double v){v=Clamp(v);return v<.5?(1-Math.Sqrt(Math.Max(0,1-4*v*v)))/2:(Math.Sqrt(Math.Max(0,1-Math.Pow(-2*v+2,2)))+1)/2;}
    static string SignalPath(string value){
        if(!Path.IsPathRooted(value))throw new ArgumentException("Signal paths must be absolute.");
        return Path.GetFullPath(value);
    }
    static void Mark(string path){
        // Existence is the protocol; close before the parent can read any content.
        using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.Read)) {
            byte[] data=Encoding.ASCII.GetBytes("ok\n");stream.Write(data,0,data.Length);
        }
    }
    [STAThread] static int Main(string[] args){
        try {
            if(args.Length!=8)throw new ArgumentException("Expected --parent PID --ready-file PATH --fade-file PATH --done-file PATH.");
            int pid=0;string ready=null,fade=null,done=null;
            for(int i=0;i<args.Length;i+=2){
                switch(args[i]){
                    case "--parent": if(pid!=0||!Int32.TryParse(args[i+1],out pid)||pid<=0)throw new ArgumentException("Invalid parent.");break;
                    case "--ready-file": if(ready!=null)throw new ArgumentException("Duplicate ready.");ready=SignalPath(args[i+1]);break;
                    case "--fade-file": if(fade!=null)throw new ArgumentException("Duplicate fade.");fade=SignalPath(args[i+1]);break;
                    case "--done-file": if(done!=null)throw new ArgumentException("Duplicate done.");done=SignalPath(args[i+1]);break;
                    default: throw new ArgumentException("Unknown argument.");
                }
            }
            if(pid<=0||ready==null||fade==null||done==null||pid==Process.GetCurrentProcess().Id)throw new ArgumentException("Missing argument.");
            string dir=Path.GetDirectoryName(done);
            if(!Directory.Exists(dir)||!String.Equals(dir,Path.GetDirectoryName(ready),StringComparison.OrdinalIgnoreCase)||!String.Equals(dir,Path.GetDirectoryName(fade),StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Use one existing private signal directory.");
            string[] paths={ready,fade,done,done+".expanded"};
            for(int i=0;i<paths.Length;i++)for(int j=0;j<i;j++)if(String.Equals(paths[i],paths[j],StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Signals must be distinct.");
            if(File.Exists(done)||File.Exists(done+".expanded"))throw new ArgumentException("Use a fresh signal directory.");
            using(Process parent=Process.GetProcessById(pid)){
                // Pin the process handle now so PID reuse cannot keep the helper alive.
                IntPtr parentHandle=parent.Handle;
                return Run(parent,ready,fade,done);
            }
        } catch { return 1; }
    }
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int kind,out uint x,out uint y);
    static float MonitorScale(IntPtr monitor){
        uint x,y;try {if(GetDpiForMonitor(monitor,0,out x,out y)==0&&x>=96&&x<=768)return x/96f;}
        catch(DllNotFoundException){}catch(EntryPointNotFoundException){}
        using(var g=Graphics.FromHwnd(IntPtr.Zero))return Math.Max(1,g.DpiX/96f);
    }
    static GraphicsPath RoundRect(float x,float y,float w,float h,float radius){
        var p=new GraphicsPath();float d=radius*2;
        p.AddArc(x,y,d,d,180,90);p.AddArc(x+w-d,y,d,d,270,90);p.AddArc(x+w-d,y+h-d,d,d,0,90);p.AddArc(x,y+h-d,d,d,90,90);p.CloseFigure();return p;
    }
    static void Brand(Graphics g,int width,int height,int alpha,float scale,double phase,Font title,Font subtitle,StringFormat format){
        g.CompositingMode=CompositingMode.SourceOver;g.SmoothingMode=SmoothingMode.AntiAlias;
        float cx=width/2f,cy=height/2f,s=scale;
        // A small center patch carries the animated glow; the full backing DIB stays untouched.
        using(var halo=new GraphicsPath()){
            halo.AddEllipse(cx-168*s,cy-95*s,336*s,190*s);
            using(var glow=new PathGradientBrush(halo)){
                glow.CenterColor=Color.FromArgb((int)(12+15*phase),163,240,187);glow.SurroundColors=new[]{Color.FromArgb(0,163,240,187)};
                g.FillPath(glow,halo);
            }
        }
        float groupW=222*s,left=cx-groupW/2,top=cy-47*s;
        using(var mark=RoundRect(left,top,43*s,43*s,13*s))
        using(var pen=new Pen(Color.FromArgb(alpha*102/255,169,237,189),s))g.DrawPath(pen,mark);
        using(var wave=new GraphicsPath()){
            wave.AddBezier(left+9*s,top+25*s,left+15*s,top+4*s,left+19*s,top+40*s,left+25*s,top+22*s);
            wave.AddBezier(left+25*s,top+22*s,left+29*s,top+9*s,left+31*s,top+19*s,left+34*s,top+16*s);
            using(var pen=new Pen(Color.FromArgb(alpha,180,244,200),1.7f*s)){pen.StartCap=LineCap.Round;pen.EndCap=LineCap.Round;g.DrawPath(pen,wave);}
        }
        using(var textFormat=(StringFormat)StringFormat.GenericTypographic.Clone()){
            textFormat.FormatFlags|=StringFormatFlags.MeasureTrailingSpaces;
            float x=left+55*s,y=top+2*s;
            string name="RPEN++";
            for(int i=0;i<name.Length;i++){
                string letter=name[i].ToString();
                using(var brush=new SolidBrush(i<4?Color.FromArgb(alpha,236,255,244):Color.FromArgb(alpha,169,237,189)))g.DrawString(letter,title,brush,x,y,textFormat);
                x+=g.MeasureString(letter,title,PointF.Empty,textFormat).Width+s;
            }
            string caption="RE:PHIEDIT NEXT";float total=0;
            for(int i=0;i<caption.Length;i++)total+=g.MeasureString(caption[i].ToString(),subtitle,PointF.Empty,textFormat).Width+(i+1<caption.Length?3*s:0);
            x=cx-total/2;
            using(var brush=new SolidBrush(Color.FromArgb(255,176,203,189)))for(int i=0;i<caption.Length;i++){
                string letter=caption[i].ToString();g.DrawString(letter,subtitle,brush,x,top+56*s,textFormat);
                x+=g.MeasureString(letter,subtitle,PointF.Empty,textFormat).Width+3*s;
            }
        }
        using(var brush=new SolidBrush(Color.FromArgb(32,185,245,206)))g.FillRectangle(brush,cx-39*s,top+94*s,78*s,2*s);
        using(var brush=new SolidBrush(Color.FromArgb(alpha,169,237,189)))g.FillRectangle(brush,cx-39*s+(float)(44*phase)*s,top+94*s,34*s,2*s);
        g.Flush(FlushIntention.Sync);
    }
    // Only four radius-square blocks are copied. Restore immediately after ULW so future
    // crops never inherit transparent pixels from an earlier, smaller HWND.
    sealed class Corners {
        readonly byte[][] saved=new byte[4][],masked=new byte[4][];readonly int maximum;
        int radius,x,y,w,h,stride;
        public Corners(int max){maximum=max;for(int i=0;i<4;i++){saved[i]=new byte[max*max*4];masked[i]=new byte[max*max*4];}}
        public void Apply(IntPtr bits,int fullWidth,int cropX,int cropY,int width,int height,int r){
            radius=Math.Min(Math.Min(r,maximum),Math.Min(width,height)/2);x=cropX;y=cropY;w=width;h=height;stride=fullWidth*4;
            for(int c=0;c<4;c++)for(int row=0;row<radius;row++){
                int px=x+((c&1)==0?0:w-radius),py=y+(c<2?0:h-radius)+row,offset=row*radius*4;
                Marshal.Copy(IntPtr.Add(bits,py*stride+px*4),saved[c],offset,radius*4);
                for(int col=0;col<radius;col++){
                    double dx=radius-((c&1)==0?col+.5:radius-col-.5),dy=radius-(c<2?row+.5:radius-row-.5);
                    double coverage=Clamp(radius+.5-Math.Sqrt(dx*dx+dy*dy));
                    for(int channel=0;channel<4;channel++)masked[c][offset+col*4+channel]=(byte)Math.Round(saved[c][offset+col*4+channel]*coverage);
                }
                Marshal.Copy(masked[c],offset,IntPtr.Add(bits,py*stride+px*4),radius*4);
            }
        }
        public void Restore(IntPtr bits){for(int c=0;c<4;c++)for(int row=0;row<radius;row++){
            int px=x+((c&1)==0?0:w-radius),py=y+(c<2?0:h-radius)+row;
            Marshal.Copy(saved[c],row*radius*4,IntPtr.Add(bits,py*stride+px*4),radius*4);
        }}
    }
    public static void RenderPreview(string path){
        const float scale=1.25f;int w=450,h=275;
        using(var image=new Bitmap(w,h,PixelFormat.Format32bppPArgb))
        using(var g=Graphics.FromImage(image))
        using(var title=new Font("Segoe UI Semibold",31*scale,FontStyle.Regular,GraphicsUnit.Pixel))
        using(var subtitle=new Font("Segoe UI",10*scale,FontStyle.Regular,GraphicsUnit.Pixel))
        using(var format=new StringFormat()){
            g.Clear(Color.Transparent);
            using(var clip=RoundRect(0,0,w,h,24*scale)){
                g.SetClip(clip);
                using(var brush=new LinearGradientBrush(new Rectangle(0,0,w,h),Color.FromArgb(255,38,63,52),Color.FromArgb(255,16,39,31),140f))g.FillRectangle(brush,0,0,w,h);
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                Brand(g,w,h,255,scale,1,title,subtitle,format);
            }
            image.Save(path,ImageFormat.Png);
        }
    }
    static int Run(Process parent,string ready,string fade,string done){
        IntPtr oldDpi=IntPtr.Zero,screen=IntPtr.Zero,dc=IntPtr.Zero,dib=IntPtr.Zero,oldBitmap=IntPtr.Zero,hwnd=IntPtr.Zero;
        IntPtr instance=GetModuleHandle(null);string cls="RPEN_Startup_"+Guid.NewGuid().ToString("N");bool registered=false;
        var clock=Stopwatch.StartNew();
        try {
            try {oldDpi=SetThreadDpiAwarenessContext(new IntPtr(-4));if(oldDpi==IntPtr.Zero)throw new InvalidOperationException("DPI awareness failed.");}
            catch(EntryPointNotFoundException){if(!SetProcessDPIAware())throw new InvalidOperationException("DPI awareness unavailable.");}
            POINT cursor;Check(GetCursorPos(out cursor),"GetCursorPos");var mi=new MONITORINFO();mi.cbSize=Marshal.SizeOf(typeof(MONITORINFO));Check(GetMonitorInfo(MonitorFromPoint(cursor,2),ref mi),"GetMonitorInfo");
            int width=mi.work.right-mi.work.left,height=mi.work.bottom-mi.work.top;
            if(width<=0||height<=0||(long)width*height>64000000)throw new InvalidOperationException("Unsupported work area.");
            float scale=MonitorScale(MonitorFromPoint(cursor,2));
            int smallW=Math.Min((int)Math.Round(360*scale),width),smallH=Math.Min((int)Math.Round(220*scale),height);
            int maxRadius=(int)Math.Ceiling(24*scale);var corners=new Corners(maxRadius);
            screen=GetDC(IntPtr.Zero);if(screen==IntPtr.Zero)throw new Win32Exception();
            dc=CreateCompatibleDC(screen);if(dc==IntPtr.Zero)throw new Win32Exception();
            var info=new BITMAPINFO();info.header.size=(uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));info.header.width=width;info.header.height=-height;info.header.planes=1;info.header.bitCount=32;
            IntPtr bits;dib=CreateDIBSection(screen,ref info,0,out bits,IntPtr.Zero,0);if(dib==IntPtr.Zero||bits==IntPtr.Zero)throw new Win32Exception();
            oldBitmap=SelectObject(dc,dib);if(oldBitmap==IntPtr.Zero||oldBitmap==new IntPtr(-1))throw new Win32Exception();
            using(var bitmap=new Bitmap(width,height,width*4,PixelFormat.Format32bppPArgb,bits))
            using(var g=Graphics.FromImage(bitmap))
            using(var title=new Font("Segoe UI Semibold",31*scale,FontStyle.Regular,GraphicsUnit.Pixel))
            using(var subtitle=new Font("Segoe UI",10*scale,FontStyle.Regular,GraphicsUnit.Pixel))
            using(var format=new StringFormat()){
                g.CompositingMode=CompositingMode.SourceCopy;
                using(var brush=new LinearGradientBrush(new Rectangle(0,0,width,height),Color.FromArgb(255,38,63,52),Color.FromArgb(255,16,39,31),140f))g.FillRectangle(brush,0,0,width,height);
                g.Flush(FlushIntention.Sync);GdiFlush();
                // Capture the exact original gradient bytes once. Breathing touches only this patch.
                int patchW=Math.Min((int)Math.Ceiling(340*scale),width),patchH=Math.Min((int)Math.Ceiling(196*scale),height),patchX=(width-patchW)/2,patchY=(height-patchH)/2,rowBytes=patchW*4;
                byte[] background=new byte[rowBytes*patchH];
                for(int y=0;y<patchH;y++)Marshal.Copy(IntPtr.Add(bits,((patchY+y)*width+patchX)*4),background,y*rowBytes,rowBytes);
                g.SetClip(new Rectangle(patchX,patchY,patchW,patchH));
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                format.Alignment=StringAlignment.Center;format.LineAlignment=StringAlignment.Center;
                Brand(g,width,height,255,scale,1,title,subtitle,format);GdiFlush();
                var wc=new WNDCLASSEX();wc.cbSize=(uint)Marshal.SizeOf(typeof(WNDCLASSEX));wc.proc=Marshal.GetFunctionPointerForDelegate(proc);wc.instance=instance;wc.name=cls;
                Check(RegisterClassEx(ref wc)!=0,"RegisterClassEx");registered=true;
                // LAYERED | TOOLWINDOW | NOACTIVATE | TRANSPARENT | TOPMOST. Never focus the helper.
                hwnd=CreateWindowEx(0x00080000|0x00000080|0x08000000|0x00000020|0x00000008,cls,"RPEN startup",0x80000000,mi.work.left+(width-smallW)/2,mi.work.top+(height-smallH)/2,smallW,smallH,IntPtr.Zero,IntPtr.Zero,instance,IntPtr.Zero);
                if(hwnd==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
                var blend=new BLENDFUNCTION();blend.alpha=255;blend.format=1;
                int lastW=smallW,lastH=smallH,lastAlpha=255;bool first=true;
                int state=0;double expansionStart=0,expandedAt=0,fadeStart=0;
                running=true;
                while(running){
                    MSG msg;while(PeekMessage(out msg,IntPtr.Zero,0,0,1)){if(msg.message==0x0012){running=false;break;}TranslateMessage(ref msg);DispatchMessage(ref msg);}
                    if(!running||!IsWindow(hwnd)||(GetAsyncKeyState(0x1B)&0x8000)!=0)return 2;
                    if(parent.HasExited)return 4;
                    double now=clock.Elapsed.TotalMilliseconds;if(now>=30000)return 3;
                    bool repaint=false;int w=lastW,h=lastH,alpha=lastAlpha;double roundness=state==0?1:0;
                    // Breathing and expansion share the first visible frame; readiness gates only handoff.
                    for(int y=0;y<patchH;y++)Marshal.Copy(background,y*rowBytes,IntPtr.Add(bits,((patchY+y)*width+patchX)*4),rowBytes);
                    double phase=(1-Math.Cos(now*2*Math.PI/1500))/2;
                    int brandAlpha=(int)Math.Round(255*(.65+.35*phase));
                    Brand(g,width,height,brandAlpha,scale,phase,title,subtitle,format);GdiFlush();repaint=true;
                    if(state==0){state=1;expansionStart=now;}
                    if(state==1){
                        double t=Clamp((now-expansionStart)/2500),eased=InOutCirc(t);roundness=1-eased;
                        w=smallW+(int)Math.Round((width-smallW)*eased);h=smallH+(int)Math.Round((height-smallH)*eased);
                        // Publish expanded only after committing the final physical bounds below.
                        if(t>=1)repaint=true;
                    }
                    if(state==2){
                        if(File.Exists(fade)){
                            Check(SetWindowPos(hwnd,new IntPtr(-1),0,0,0,0,0x0001|0x0002|0x0010),"Handoff topmost");
                            state=3;fadeStart=now;
                        } else if(now-expandedAt>=15000)return 3;
                    }
                    if(state==1)alpha=(int)Math.Round(255*Ease((now-expansionStart)/400));
                    if(state==3)alpha=(int)Math.Round(255*(1-Ease((now-fadeStart)/900)));
                    if(first||repaint||w!=lastW||h!=lastH||alpha!=lastAlpha){
                        var dest=new POINT(mi.work.left+(width-w)/2,mi.work.top+(height-h)/2);var size=new SIZE(w,h);var src=new POINT((width-w)/2,(height-h)/2);
                        blend.alpha=(byte)alpha;
                        corners.Apply(bits,width,src.x,src.y,w,h,(int)Math.Round(maxRadius*roundness));
                        try {Check(UpdateLayeredWindow(hwnd,screen,ref dest,ref size,dc,ref src,0,ref blend,2),"UpdateLayeredWindow");}
                        finally {corners.Restore(bits);}
                        lastW=w;lastH=h;lastAlpha=alpha;
                        if(first){ShowWindow(hwnd,4);first=false;}
                    }
                    if(state==1&&now-expansionStart>=2500){Mark(done+".expanded");state=2;expandedAt=now;}
                    if(state==3&&now-fadeStart>=900){
                        // Force the final transparent commit before notifying the parent.
                        Mark(done);return 0;
                    }
                    double flushStart=clock.Elapsed.TotalMilliseconds;int hr=DwmFlush();
                    if(hr!=0)Thread.Sleep(15);else if(clock.Elapsed.TotalMilliseconds-flushStart<1)Thread.Sleep(1);
                }
                return 2;
            }
        } finally {
            running=false;
            if(hwnd!=IntPtr.Zero&&IsWindow(hwnd))DestroyWindow(hwnd);
            if(registered)UnregisterClass(cls,instance);
            if(oldBitmap!=IntPtr.Zero&&oldBitmap!=new IntPtr(-1)&&dc!=IntPtr.Zero)SelectObject(dc,oldBitmap);
            if(dib!=IntPtr.Zero)DeleteObject(dib);
            if(dc!=IntPtr.Zero)DeleteDC(dc);
            if(screen!=IntPtr.Zero)ReleaseDC(IntPtr.Zero,screen);
            if(oldDpi!=IntPtr.Zero)SetThreadDpiAwarenessContext(oldDpi);
            GC.KeepAlive(proc);
        }
    }
}
