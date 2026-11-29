import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
const states=["idle","happy","confident","thinking","analyzing","writing","surprised","attention","uncertain","understanding","executing","warning","error","offline","sleeping","listening","speaking","processing"];
test("all 18 pet states have six-frame SVG spritesheets",()=>{for(const state of states){const file=join(process.cwd(),"public","pet",state+".svg");assert.ok(existsSync(file),"missing "+state);const svg=readFileSync(file,"utf8");assert.ok(svg.includes('width="576" height="96"'));for(const x of [0,96,192,288,384,480])assert.ok(svg.includes('<g transform="translate('+x+',0)">'),state+" missing frame at "+x);}});
test("PetSprite uses six-step CSS sprite animation",()=>{const c=readFileSync(join(process.cwd(),"app/components/ai/pet-sprite.tsx"),"utf8");assert.ok(c.includes('backgroundSize:"600% 100%"'));assert.ok(c.includes("steps(6,end)"));});
