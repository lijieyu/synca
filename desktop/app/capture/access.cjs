// Private rollout: trust only the authenticated server profile, never renderer email.
function createCaptureAccess({getToken,fetchProfile}){
 let ownerToken=null,epoch=0;
 const verify=async()=>{
  const generation=++epoch;
  const token=getToken();if(!token)return false;
  try{
   const profile=await fetchProfile(token);
   const allowed=generation===epoch&&getToken()===token&&typeof profile?.email==='string'&&profile.email.trim().toLowerCase()==='jieyu.li@icloud.com';
   if(generation===epoch)ownerToken=allowed?token:null;
   return allowed;
  }catch{if(generation===epoch)ownerToken=null;return false;}
 };
 verify.allowed=()=>Boolean(ownerToken&&getToken()===ownerToken);
 verify.reset=()=>{epoch++;ownerToken=null;};
 return verify;
}
module.exports={createCaptureAccess};
