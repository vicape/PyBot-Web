import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import AuthenticatedRehearsal from "./AuthenticatedRehearsal.jsx";

const requireCheck=(value,message)=>{if(!value)throw new Error(message);};
async function waitFor(fn,message){
  for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}
  throw new Error(message);
}
export async function testAuthenticatedUi({root,credentials,transport}){
  const view=createRoot(root);
  flushSync(()=>view.render(<AuthenticatedRehearsal transport={transport}/>));
  const title=()=>root.querySelector("h1")?.textContent;
  const button=label=>[...root.querySelectorAll("button")].find(b=>b.textContent===label);
  const click=label=>{const b=button(label);requireCheck(b&&!b.disabled,"Missing or disabled UI control: "+label);b.click();};
  async function login(account,expected){
    const form=root.querySelector("form");
    requireCheck(form,"Login form missing");
    form.querySelector('[name="email"]').value=account.email;
    form.querySelector('[name="password"]').value=account.password;
    form.dispatchEvent(new window.Event("submit",{cancelable:true,bubbles:true}));
    await waitFor(()=>title()===expected,"Expected view after actual login: "+expected);
  }
  try {
    await login(credentials.teacher,"Asistente docente");
    requireCheck(root.textContent.includes("0 de 2"),"Wrong live class figures");
    requireCheck(!button("Pedir una pista"),"Student controls visible to teacher");
    click("Cerrar sesión");
    await waitFor(()=>Boolean(root.querySelector("form")),"Login missing after sign out");
    await login(credentials["learner-a"],"Tutor del alumno");
    requireCheck(root.textContent.includes("36/50 · 72%"),"Wrong progress for learner A");
    click("Pedir una pista");
    await waitFor(()=>root.textContent.includes("Pista 1"),"No rendered first hint");
    click("Otra pista");
    await waitFor(()=>root.textContent.includes("Pista 2"),"No rendered next hint");
    click("Abrir evaluación de prueba");
    await waitFor(()=>root.textContent.includes("Ayuda restringida"),"Assessment did not hide hints");
    requireCheck(!button("Otra pista"),"Assessment offered another hint");
    click("Cerrar sesión");
    await waitFor(()=>Boolean(root.querySelector("form")),"Login missing between learners");
    await login(credentials["learner-b"],"Tutor del alumno");
    requireCheck(root.textContent.includes("24/50 · 48%")&&!root.textContent.includes("36/50"),"Learner data mixed across sign-in");
    click("Abrir evaluación de prueba");
    await waitFor(()=>root.querySelector('[role="alert"]')?.textContent.includes("No tenés acceso"),"Unassigned assessment not denied");
    requireCheck(!root.textContent.includes("Ayuda restringida"),"Unassigned content leaked its protected view");
    click("Cerrar sesión");
    await waitFor(()=>!root.textContent.includes("24/50")&&Boolean(root.querySelector("form")),"Logout retained course data");
    return {teacherUI:true,twoStudentSessions:true,progress:[72,48],successiveHints:true,assessmentRestricted:true,unassignedDenied:true,logoutCleared:true};
  } finally {
    flushSync(()=>view.unmount());
  }
}
