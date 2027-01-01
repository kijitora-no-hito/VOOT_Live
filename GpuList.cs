using System.Runtime.InteropServices;
// Lists this PC's graphics adapters, so that the user can choose the one the
// browser part runs on. The identifier (LUID) changes at every boot, so the
// choice is stored by name and looked up again at each start.
static class GpuList{
 [DllImport("dxgi.dll")]static extern int CreateDXGIFactory1(ref Guid iid,out IntPtr factory);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)]delegate int EnumAdapters1(IntPtr self,uint index,out IntPtr adapter);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)]delegate int GetDesc1(IntPtr self,IntPtr desc);
 static T Method<T>(IntPtr obj,int slot)where T:Delegate=>Marshal.GetDelegateForFunctionPointer<T>(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj),slot*IntPtr.Size));
 public static List<(string Name,int High,uint Low)> Read(){
   var list=new List<(string,int,uint)>();
   if(IntPtr.Size!=8)return list;
   var iid=new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); // IDXGIFactory1
   IntPtr factory=IntPtr.Zero,desc=IntPtr.Zero;
   try{
     if(CreateDXGIFactory1(ref iid,out factory)<0||factory==IntPtr.Zero)return list;
     var next=Method<EnumAdapters1>(factory,12);
     desc=Marshal.AllocHGlobal(320);
     for(uint i=0;i<16;i++){
       if(next(factory,i,out var adapter)<0||adapter==IntPtr.Zero)break;
       try{
         // DXGI_ADAPTER_DESC1: name (128 UTF-16 units), ids, three memory
         // sizes, then the LUID at 296 and the flags at 304.
         if(Method<GetDesc1>(adapter,10)(adapter,desc)<0)continue;
         bool software=(Marshal.ReadInt32(desc,304)&2)!=0;
         var name=(Marshal.PtrToStringUni(desc,128)??"").Split('\0')[0].Trim();
         if(!software&&name.Length>0)list.Add((name,Marshal.ReadInt32(desc,300),(uint)Marshal.ReadInt32(desc,296)));
       }finally{Marshal.Release(adapter);}
     }
   }catch(Exception e)when(e is DllNotFoundException or EntryPointNotFoundException or COMException or AccessViolationException){}
   finally{
     if(desc!=IntPtr.Zero)Marshal.FreeHGlobal(desc);
     if(factory!=IntPtr.Zero)Marshal.Release(factory);
   }
   return list;
 }
}
