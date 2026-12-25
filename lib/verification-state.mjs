// Tracks a human answer and explicit server feedback; never solves a challenge.
export function createVerificationState(){
 let phase='challenge',submittedAt=0,submittedKeys=new Set(),revision=0;
 return {
  submit(keys){phase='pending';submittedAt=Date.now();submittedKeys=new Set(keys);revision++;},
  message(text){if(!submittedAt)return;
   if(/(?:captcha|verification|verify|verif|code|answer).{0,55}(?:incorrect|invalid|wrong|failed|try again)|(?:incorrect|invalid|wrong|failed).{0,55}(?:captcha|verification|code|answer)/i.test(text)){phase='challenge';revision++;}
   else if(/(?:successfully verified|verification (?:successful|complete|passed)|captcha (?:passed|solved|completed)|you (?:are|have been) verified)/i.test(text)){phase='success';revision++;}
   else if(/captcha|verify (?:you|that)|enter.{0,30}code|type.{0,30}code/i.test(text)){phase='challenge';revision++;}
  },
  snapshot(keys){if(submittedAt&&keys.some(key=>!submittedKeys.has(key))&&phase!=='challenge'){phase='challenge';revision++;}return {phase,submittedAt,submittedKeys:[...submittedKeys],revision};}
 };
}
