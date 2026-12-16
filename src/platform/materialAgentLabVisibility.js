export function showMaterialAgentLab({flag,ready,owns,privateDraft}) {
  return flag==="true" && ready===true && owns===true && privateDraft===true;
}
