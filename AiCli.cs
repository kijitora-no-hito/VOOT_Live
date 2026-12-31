using System.Diagnostics;
using System.Text;
using System.Text.Json;
// Asks an AI command-line tool that the user has installed and signed in to
// (Claude Code's "claude", or OpenAI's "codex") to write the studio talk.
// The app holds no key: the tool uses the user's own sign-in. The prompt goes
// to the tool's standard input only, never into a command line.
static class AiCli {
 static readonly Dictionary<string,string[]> tools=new(){
   ["claude"]=["-p","--output-format","text"],
   ["codex"]=["exec","--skip-git-repo-check","-"]
 };
 static string? Find(string name){
   var folders=(Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries).ToList();
   var home=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
   folders.Add(Path.Combine(home,".local","bin"));
   folders.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"npm"));
   foreach(var folder in folders)foreach(var ext in new[]{".exe",".cmd"}){
     try{
       var path=Path.Combine(folder.Trim('"'),name+ext);
       if(File.Exists(path))return path;
     }catch(ArgumentException){}
   }
   return null;
 }
 public static async Task<string> Ask(JsonElement request){
   int id=0;
   string Reply(string? text,string? error)=>JsonSerializer.Serialize(new{aiTalk=new{id,text,error}});
   if(request.ValueKind!=JsonValueKind.Object||!request.TryGetProperty("id",out var key)||!key.TryGetInt32(out id))return Reply(null,"bad");
   if(!request.TryGetProperty("engine",out var engine)||engine.ValueKind!=JsonValueKind.String||
      !tools.TryGetValue(engine.GetString()??"",out var args))return Reply(null,"bad");
   if(!request.TryGetProperty("prompt",out var prompt)||prompt.ValueKind!=JsonValueKind.String)return Reply(null,"bad");
   var name=engine.GetString()!;
   if(request.TryGetProperty("check",out var check)&&check.ValueKind==JsonValueKind.True)return Reply(Find(name)==null?null:"ok",Find(name)==null?"missing":null);
   var exe=Find(name);
   if(exe==null)return Reply(null,"missing");
   var info=new ProcessStartInfo{
     RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,UseShellExecute=false,CreateNoWindow=true,
     StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8,StandardInputEncoding=new UTF8Encoding(false),
     // An empty folder of its own: the tool has no project files to look at.
     WorkingDirectory=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"VootLiveTalk")).FullName
   };
   // A .cmd launcher needs the command interpreter. Its arguments are fixed.
   if(exe.EndsWith(".cmd",StringComparison.OrdinalIgnoreCase)){
     info.FileName=Environment.GetEnvironmentVariable("ComSpec")??"cmd.exe";
     info.ArgumentList.Add("/d");info.ArgumentList.Add("/c");info.ArgumentList.Add(exe);
   }else info.FileName=exe;
   foreach(var a in args)info.ArgumentList.Add(a);
   try{
     using var process=Process.Start(info);
     if(process==null)return Reply(null,"failed");
     using var limit=new CancellationTokenSource(TimeSpan.FromSeconds(90));
     try{
       var output=process.StandardOutput.ReadToEndAsync(limit.Token);
       var errors=process.StandardError.ReadToEndAsync(limit.Token);
       await process.StandardInput.WriteAsync(prompt.GetString().AsMemory(),limit.Token);
       process.StandardInput.Close();
       await process.WaitForExitAsync(limit.Token);
       var text=await output;await errors;
       if(process.ExitCode!=0||string.IsNullOrWhiteSpace(text))return Reply(null,"failed");
       return Reply(text.Length>60000?text[..60000]:text,null);
     }catch(OperationCanceledException){
       try{process.Kill(true);}catch(Exception){}
       return Reply(null,"timeout");
     }
   }catch(Exception ex)when(ex is System.ComponentModel.Win32Exception or IOException or InvalidOperationException){return Reply(null,"failed");}
 }
}
