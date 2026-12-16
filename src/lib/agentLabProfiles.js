// Product defaults live here, not in the teacher's prompt.
export const LAB_PROFILES = Object.freeze({
  lesson:{duration:50,summary:"Apertura, desarrollo, práctica y cierre",hint:"Ej.: Qué es la presión atmosférica",rule:"Presentá un objetivo observable, una apertura, una explicación con ejemplo trabajado, práctica del alumno y un cierre. Respetá los minutos asignados a cada bloque."},
  activity:{duration:25,summary:"Pasos, entrega y criterios de éxito",hint:"Ej.: Comparar dos explicaciones del mismo fenómeno",rule:"Incluí materiales, pasos realizables, producto esperado y criterios de éxito. La práctica es el centro de la ficha."},
  assessment:{duration:45,summary:"Consignas y solucionario separados",hint:"Ej.: Evaluar el uso de bucles con un solo programa",rule:"Separá lo que recibe el alumno de la pauta docente. Ordená las consignas de menor a mayor dificultad. No agregues preguntas extra ni puntajes escondidos."},
  guide:{duration:null,summary:"Explicación, ejemplos y práctica",hint:"Ej.: Una guía para empezar a usar el SV106",rule:"Escribí un material que un alumno pueda leer por su cuenta. Incluí explicación progresiva, ejemplos concretos, errores frecuentes y una práctica breve. No lo fuerces a un plan de clase ni inventes horarios."},
  rubric:{duration:null,summary:"Criterios y niveles de logro",hint:"Ej.: Evaluar una presentación oral de Historia",rule:"Creá una rúbrica para el trabajo pedido, con criterios observables, niveles claramente distintos y pautas de uso. Evitá criterios genéricos y no inventes una duración."},
  project:{duration:null,summary:"Desafío, etapas y producto final",hint:"Ej.: Diseñar un jardín que ahorre agua",rule:"Definí un desafío, destinatario, etapas con entregables y criterios de éxito. No asumas materiales ni tiempo que no hayan sido indicados."},
  other:{duration:null,summary:"Según el formato que indiques",hint:"Contá qué formato necesitás",rule:"Adaptá la estructura al formato concreto que pidió el docente, sin imponer una clase o un examen."},
});
export function labProfile(type){return Object.hasOwn(LAB_PROFILES,type)?LAB_PROFILES[type]:LAB_PROFILES.lesson;}
export function labSetup(type, settings={}, detected={}){
  const profile=labProfile(type);
  const value=k=>settings[k]!==""&&settings[k]!=null?settings[k]:detected[k]??"";
  const hasDuration=profile.duration!=null;
  const duration=hasDuration?(value("hours")!==""||value("minutes")!==""?Number(value("hours")||0)*60+Number(value("minutes")||0):profile.duration):null;
  return {profile,duration,longExam:type==="assessment"&&duration>120,
    count:type==="assessment"?Number(value("questionCount")||5):null,
    points:type==="assessment"?Number(value("points")||100):null};
}
