using System.Buffers.Binary;
// A recording is written piece by piece as a fragmented MP4: a short header,
// then many fragments, each with its own small table. Such a file has no
// overall index, so many players cannot seek in it or show its length.
// This turns the finished file into an ordinary MP4 without moving the
// picture and sound data: one index for the whole file is built from the
// fragment tables and appended, and the old header and the fragment tables
// are relabelled as unused space. Nothing is changed unless the whole file
// was understood, and the new index is complete on disk before the old
// header is retired.
static class Mp4Finish{
 sealed class Track{
   public uint Id,Timescale,TrexDuration,TrexSize,TrexFlags;
   public ulong Time;
   public readonly List<uint> Durations=new(),Sizes=new();
   public readonly List<int> Offsets=new();          // composition offsets
   public readonly List<uint> Keys=new();            // sync samples, 1-based
   public readonly List<(long At,uint Count)> Chunks=new();
   public bool AnyOffset,AnyNonKey;
   public ulong Total;
 }
 readonly record struct Box(string Type,int Start,int Body,int End);
 static uint U32(ReadOnlySpan<byte> b,int at)=>BinaryPrimitives.ReadUInt32BigEndian(b[at..]);
 static ulong U64(ReadOnlySpan<byte> b,int at)=>BinaryPrimitives.ReadUInt64BigEndian(b[at..]);
 static IEnumerable<Box> Children(byte[] b,int start,int end){
   int p=start;
   while(p+8<=end){
     long size=U32(b,p);int head=8;
     if(size==1){if(p+16>end)throw new InvalidDataException();size=(long)U64(b,p+8);head=16;}
     else if(size==0)size=end-p;
     if(size<head||p+size>end)throw new InvalidDataException();
     yield return new Box(System.Text.Encoding.Latin1.GetString(b,p+4,4),p,p+head,(int)(p+size));
     p+=(int)size;
   }
 }
 static Box? Find(byte[] b,Box parent,string type){foreach(var c in Children(b,parent.Body,parent.End))if(c.Type==type)return c;return null;}
 static byte[] Wrap(string type,params byte[][] parts){
   int size=8+parts.Sum(p=>p.Length);
   var r=new byte[size];
   BinaryPrimitives.WriteUInt32BigEndian(r,(uint)size);
   System.Text.Encoding.Latin1.GetBytes(type,r.AsSpan(4));
   int at=8;foreach(var p in parts){p.CopyTo(r,at);at+=p.Length;}
   return r;
 }
 static byte[] Words(params uint[] v){var r=new byte[v.Length*4];for(int i=0;i<v.Length;i++)BinaryPrimitives.WriteUInt32BigEndian(r.AsSpan(i*4),v[i]);return r;}

 public static bool Run(string path){
   try{
     using var file=new FileStream(path,FileMode.Open,FileAccess.ReadWrite,FileShare.None);
     long length=file.Length;
     var head=new byte[16];
     (long At,long Size)? moovAt=null;
     var fragments=new List<(long At,long Size)>();
     for(long p=0;p<length;){
       file.Position=p;
       if(file.Read(head,0,8)<8)return false;
       long size=U32(head,0);
       if(size==1){if(file.Read(head,8,8)<8)return false;size=(long)U64(head,8);}
       else if(size==0)size=length-p;
       if(size<8||p+size>length)return false;
       var type=System.Text.Encoding.Latin1.GetString(head,4,4);
       if(type=="moov"){if(moovAt!=null)return false;moovAt=(p,size);}
       else if(type=="moof")fragments.Add((p,size));
       p+=size;
     }
     if(moovAt==null||fragments.Count==0||moovAt.Value.Size>16<<20)return false;

     var moov=new byte[moovAt.Value.Size];
     file.Position=moovAt.Value.At;file.ReadExactly(moov);
     var root=Children(moov,0,moov.Length).First();
     var tracks=new Dictionary<uint,Track>();
     foreach(var trak in Children(moov,root.Body,root.End).Where(c=>c.Type=="trak")){
       var tkhd=Find(moov,trak,"tkhd")??throw new InvalidDataException();
       var mdia=Find(moov,trak,"mdia")??throw new InvalidDataException();
       var mdhd=Find(moov,mdia,"mdhd")??throw new InvalidDataException();
       var t=new Track{Id=U32(moov,tkhd.Body+(moov[tkhd.Body]==1?20:12)),Timescale=U32(moov,mdhd.Body+(moov[mdhd.Body]==1?20:12))};
       if(t.Timescale==0)return false;
       tracks[t.Id]=t;
     }
     var mvex=Find(moov,root,"mvex");
     if(mvex==null||tracks.Count==0)return false;
     foreach(var trex in Children(moov,mvex.Value.Body,mvex.Value.End).Where(c=>c.Type=="trex")){
       if(!tracks.TryGetValue(U32(moov,trex.Body+4),out var t))continue;
       t.TrexDuration=U32(moov,trex.Body+12);t.TrexSize=U32(moov,trex.Body+16);t.TrexFlags=U32(moov,trex.Body+20);
     }

     foreach(var (at,size) in fragments){
       if(size>64<<20)return false;
       var moof=new byte[size];
       file.Position=at;file.ReadExactly(moof);
       var top=Children(moof,0,moof.Length).First();
       long next=at;                                   // where a run without an offset continues
       foreach(var traf in Children(moof,top.Body,top.End).Where(c=>c.Type=="traf")){
         var tfhd=Find(moof,traf,"tfhd")??throw new InvalidDataException();
         uint flags=U32(moof,tfhd.Body)&0xFFFFFF;
         if(!tracks.TryGetValue(U32(moof,tfhd.Body+4),out var t))continue;
         int q=tfhd.Body+8;
         long based=at;
         if((flags&1)!=0){based=(long)U64(moof,q);q+=8;}
         if((flags&2)!=0)q+=4;
         uint duration=t.TrexDuration,bytes=t.TrexSize,sampleFlags=t.TrexFlags;
         if((flags&8)!=0){duration=U32(moof,q);q+=4;}
         if((flags&0x10)!=0){bytes=U32(moof,q);q+=4;}
         if((flags&0x20)!=0){sampleFlags=U32(moof,q);q+=4;}
         var tfdt=Find(moof,traf,"tfdt");
         if(tfdt!=null){
           ulong begin=moof[tfdt.Value.Body]==1?U64(moof,tfdt.Value.Body+4):U32(moof,tfdt.Value.Body+4);
           // Each fragment says when it begins, and that is what counts. The
           // last sample before it is made longer or shorter to end there,
           // which also keeps a gap where the recording was paused.
           if(t.Durations.Count==0)t.Time=begin;
           else if(begin!=t.Time){
             long last=(long)t.Durations[^1]+((long)begin-(long)t.Time);
             if(last>0&&last<uint.MaxValue){t.Total=t.Total-t.Durations[^1]+(ulong)last;t.Durations[^1]=(uint)last;t.Time=begin;}
           }
         }
         foreach(var trun in Children(moof,traf.Body,traf.End).Where(c=>c.Type=="trun")){
           uint f=U32(moof,trun.Body)&0xFFFFFF;bool signed=moof[trun.Body]==1;
           uint count=U32(moof,trun.Body+4);
           int r=trun.Body+8;
           long data=next;
           if((f&1)!=0){data=based+(int)U32(moof,r);r+=4;}
           uint first=sampleFlags;bool hasFirst=(f&4)!=0;
           if(hasFirst){first=U32(moof,r);r+=4;}
           int each=((f&0x100)!=0?4:0)+((f&0x200)!=0?4:0)+((f&0x400)!=0?4:0)+((f&0x800)!=0?4:0);
           if(count==0)continue;
           if(r+(long)count*each>trun.End)return false;
           t.Chunks.Add((data,count));
           long run=0;
           for(uint i=0;i<count;i++){
             uint d=duration,s=bytes,fl=i==0&&hasFirst?first:sampleFlags;int shift=0;
             if((f&0x100)!=0){d=U32(moof,r);r+=4;}
             if((f&0x200)!=0){s=U32(moof,r);r+=4;}
             if((f&0x400)!=0){fl=U32(moof,r);r+=4;}
             if((f&0x800)!=0){shift=signed?(int)U32(moof,r):checked((int)U32(moof,r));r+=4;}
             t.Durations.Add(d);t.Sizes.Add(s);t.Offsets.Add(shift);
             if(shift!=0)t.AnyOffset=true;
             if((fl&0x10000)!=0)t.AnyNonKey=true;else t.Keys.Add((uint)t.Durations.Count);
             t.Time+=d;t.Total+=d;run+=s;
           }
           if(data<0||data+run>length)return false;
           next=data+run;
         }
       }
     }
     if(tracks.Values.Any(t=>t.Durations.Count==0))return false;

     uint movieScale=0;
     var mvhd=Find(moov,root,"mvhd")??throw new InvalidDataException();
     movieScale=U32(moov,mvhd.Body+(moov[mvhd.Body]==1?20:12));
     if(movieScale==0)return false;
     ulong InMovie(Track t)=>(ulong)Math.Round((double)t.Total*movieScale/t.Timescale);
     ulong whole=tracks.Values.Max(InMovie);
     // Writes a length into a header box, in its 32-bit or 64-bit form.
     byte[] Timed(Box box,int at32,int at64,ulong value){
       var copy=moov[box.Start..box.End];
       bool wide=copy[box.Body-box.Start]==1;
       int at=box.Body-box.Start+(wide?at64:at32);
       if(wide)BinaryPrimitives.WriteUInt64BigEndian(copy.AsSpan(at),value);
       else BinaryPrimitives.WriteUInt32BigEndian(copy.AsSpan(at),checked((uint)value));
       return copy;
     }
     byte[] Table(Track t,Box stbl){
       var parts=new List<byte[]>();
       foreach(var c in Children(moov,stbl.Body,stbl.End))
         if(c.Type is not("stts" or "stsc" or "stsz" or "stz2" or "stco" or "co64" or "stss" or "ctts"))parts.Add(moov[c.Start..c.End]);
       var runs=new List<uint>();
       for(int i=0;i<t.Durations.Count;){int j=i;while(j<t.Durations.Count&&t.Durations[j]==t.Durations[i])j++;runs.Add((uint)(j-i));runs.Add(t.Durations[i]);i=j;}
       parts.Add(Wrap("stts",Words(0,(uint)(runs.Count/2)),Words(runs.ToArray())));
       if(t.AnyOffset){
         bool negative=t.Offsets.Any(o=>o<0);
         var shifts=new List<uint>();
         for(int i=0;i<t.Offsets.Count;){int j=i;while(j<t.Offsets.Count&&t.Offsets[j]==t.Offsets[i])j++;shifts.Add((uint)(j-i));shifts.Add((uint)t.Offsets[i]);i=j;}
         parts.Add(Wrap("ctts",Words(negative?0x01000000u:0,(uint)(shifts.Count/2)),Words(shifts.ToArray())));
       }
       if(t.AnyNonKey)parts.Add(Wrap("stss",Words(0,(uint)t.Keys.Count),Words(t.Keys.ToArray())));
       var groups=new List<uint>();
       for(int i=0;i<t.Chunks.Count;i++)if(i==0||t.Chunks[i].Count!=t.Chunks[i-1].Count){groups.Add((uint)i+1);groups.Add(t.Chunks[i].Count);groups.Add(1);}
       parts.Add(Wrap("stsc",Words(0,(uint)(groups.Count/3)),Words(groups.ToArray())));
       parts.Add(Wrap("stsz",Words(0,0,(uint)t.Sizes.Count),Words(t.Sizes.ToArray())));
       var places=new byte[t.Chunks.Count*8];
       for(int i=0;i<t.Chunks.Count;i++)BinaryPrimitives.WriteUInt64BigEndian(places.AsSpan(i*8),(ulong)t.Chunks[i].At);
       parts.Add(Wrap("co64",Words(0,(uint)t.Chunks.Count),places));
       return Wrap("stbl",parts.ToArray());
     }
     // Copies a box, replacing the children named in `swap`.
     byte[] Rebuild(Box box,Func<Box,byte[]?> swap)=>Wrap(box.Type,Children(moov,box.Body,box.End).Select(c=>swap(c)??moov[c.Start..c.End]).ToArray());
     var pieces=new List<byte[]>();
     foreach(var c in Children(moov,root.Body,root.End)){
       if(c.Type=="mvex")continue;
       if(c.Type=="mvhd"){pieces.Add(Timed(c,16,24,whole));continue;}
       if(c.Type!="trak"){pieces.Add(moov[c.Start..c.End]);continue;}
       var tkhd=Find(moov,c,"tkhd")!.Value;
       var t=tracks[U32(moov,tkhd.Body+(moov[tkhd.Body]==1?20:12))];
       pieces.Add(Rebuild(c,x=>x.Type=="tkhd"?Timed(x,20,28,InMovie(t)):x.Type!="mdia"?null:
         Rebuild(x,y=>y.Type=="mdhd"?Timed(y,16,24,t.Total):y.Type!="minf"?null:
           Rebuild(y,z=>z.Type=="stbl"?Table(t,z):null))));
     }
     var index=Wrap("moov",pieces.ToArray());

     // The new index first, safely on disk; only then the old tables go.
     file.Position=length;file.Write(index);file.Flush(true);
     var unused="free"u8.ToArray();
     file.Position=moovAt.Value.At+4;file.Write(unused);
     foreach(var (at,_) in fragments){file.Position=at+4;file.Write(unused);}
     file.Flush(true);
     return true;
   }catch(Exception e)when(e is IOException or UnauthorizedAccessException or InvalidDataException or OverflowException or ArgumentException or EndOfStreamException or InvalidOperationException){return false;}
 }
}
