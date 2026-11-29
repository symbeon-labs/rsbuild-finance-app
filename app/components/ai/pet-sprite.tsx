import type { CSSProperties } from "react";
export const PET_ANIMATION_STATES = ["idle", "happy", "confident", "thinking", "analyzing", "writing", "surprised", "attention", "uncertain", "understanding", "executing", "warning", "error", "offline", "sleeping", "listening", "speaking", "processing"] as const;
export type PetAnimationState = (typeof PET_ANIMATION_STATES)[number];
interface PetSpriteProps { state: PetAnimationState; size?: number; className?: string; label?: string; }
export function PetSprite({state,size=76,className,label="Assistente RSBUILD"}:PetSpriteProps){
 const style:CSSProperties={width:size,height:size,display:"block",backgroundImage:`url("/pet/${state}.svg")`,backgroundRepeat:"no-repeat",backgroundSize:"600% 100%",animation:"rsbuild-pet-sprite 1.2s steps(6,end) infinite"};
 return <><style>{`@keyframes rsbuild-pet-sprite{from{background-position:0% 0}to{background-position:100% 0}}@media(prefers-reduced-motion:reduce){.rsbuild-pet-sprite{animation:none!important;background-position:0 0}}`}</style><span role="img" aria-label={label} className={["rsbuild-pet-sprite",className].filter(Boolean).join(" ")} style={style}/></>;
}