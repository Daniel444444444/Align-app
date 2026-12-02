import {readFile}from'node:fs/promises'
import ts from'typescript'
const compile=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,uri=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
export const plansURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/ai-plans.ts',import.meta.url),'utf8')))
export const schedulingURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/scheduling.ts',import.meta.url),'utf8')).replaceAll("'./ai-plans.ts'",JSON.stringify(plansURL)))
export const schedulingServiceURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/scheduling-service.ts',import.meta.url),'utf8')).replaceAll("'./scheduling.ts'",JSON.stringify(schedulingURL)))
export const feedbackURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/feedback.ts',import.meta.url),'utf8')).replaceAll("'./scheduling.ts'",JSON.stringify(schedulingURL)).replaceAll("'./ai-plans.ts'",JSON.stringify(plansURL)))
export const feedbackServiceURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/feedback-service.ts',import.meta.url),'utf8')).replaceAll("'./feedback.ts'",JSON.stringify(feedbackURL)))
export const wellnessCoreURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/wellness-core.ts',import.meta.url),'utf8')))
export const wellnessServiceURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/wellness-service.ts',import.meta.url),'utf8')).replaceAll("'./wellness-core.ts'",JSON.stringify(wellnessCoreURL)))
