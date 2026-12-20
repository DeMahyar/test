import { MotorcycleWorld } from '../physics/motorcycleWorld';
import { buildArcadePhysicsConfig, type StageId } from '../physics/stages';
import { evaluateArcadeTerrainY } from '../physics/terrain';
import type { PlayableBikeId } from '../physics/bikes';

export const FINISH = 240;
const field = [
  {name:'آریا',id:'cross125',paint:'#ff9a41',grid:4.8,pace:13.6,caution:.9},
  {name:'رها',id:'desert_beast',paint:'#5affc2',grid:2.4,pace:15.2,caution:.72},
  {name:'سام',id:'suzuki1000',paint:'#c29aff',grid:-2.4,pace:16.4,caution:.58},
] as const;
const clamp=(v:number,min=0,max=1)=>Math.min(max,Math.max(min,v));
export interface RacePose {
  id:PlayableBikeId; name:string; paint:string; lane:number;
  snap:ReturnType<MotorcycleWorld['getRenderSnapshot']>;
}

// Parallel lanes share a deterministic terrain function but have independent bodies,
// contacts and fuel. Passing another lane never launches the other rider.
export class Race {
  countdown=3;
  place=3;
  remaining=FINISH;
  complete=false;
  readonly opponents;
  constructor(private stage:StageId){
    this.opponents=field.map((driver,i)=>{
      const world=new MotorcycleWorld(buildArcadePhysicsConfig({},stage,undefined,driver.id),stage);
      world.settleOnGrid(driver.grid);
      return {...driver,world,x:Number(driver.grid),lane:i+1,finished:false,out:false,stuck:0,delay:.09+i*.08,smoothThrottle:0,smoothBrake:0,smoothLean:0};
    });
  }
  step(dt:number,playerX:number){
    if(this.complete)return;
    const terrain=(x:number)=>evaluateArcadeTerrainY(this.stage,x);
    for(const bot of this.opponents){
      if(bot.finished||bot.out)continue;
      const world=bot.world;
      const state=world.getPhysicsDiagnostics();
      const {x,y}=state.position;
      const vx=state.linearVelocity.x;
      const grounded=state.frontWheelContact||state.rearWheelContact;
      const slope=(s:number)=>Math.atan2(terrain(s+1)-terrain(s-1),2);
      const near=slope(x), ahead=slope(x+clamp(vx*.48,2,10));
      const crest=Math.max(0,near-ahead);
      const traffic=this.opponents.some(o=>o!==bot&&!o.out&&o.x>x&&o.x-x<3);
      const push=clamp((playerX-x)/16,-1,1)+(traffic ? .42 : 0);
      const target=bot.pace+push- Math.min(6,bot.caution*(crest*8+Math.abs(ahead)*3));
      const pitch=state.bodyAngleDeg*Math.PI/180;
      const vy=state.linearVelocity.y;
      const airSeconds=clamp((vy+Math.sqrt(vy*vy+20*Math.max(0,y-terrain(x)-.75)))/10,0,.85);
      const desired=grounded?near:slope(x+vx*airSeconds)+.045;
      const lean=clamp(2.8*(pitch-desired)+state.angularVelocityRadSec*.55,-1,1);
      const rawBrake=grounded?clamp((vx-target-1.1)*.18,0,.64):0;
      bot.delay-=dt;
      const rawThrottle=bot.delay>0?0:rawBrake>.08?0:grounded?clamp(.86+(target-vx)*.19+near*.62-Math.max(0,pitch-near-.19)*2.3):.18;
      // Low-pass filter rival inputs so throttle, brake, and lean transitions stay smooth over bumps.
      const ctrlBlend=1-Math.exp(-10*dt);
      const leanBlend=1-Math.exp(-12*dt);
      bot.smoothBrake+=(rawBrake-bot.smoothBrake)*ctrlBlend;
      bot.smoothThrottle+=(rawThrottle-bot.smoothThrottle)*ctrlBlend;
      bot.smoothLean+=(lean-bot.smoothLean)*leanBlend;
      bot.stuck=vx<1.2&&grounded?bot.stuck+dt:0;
      const outLean=Math.abs(bot.smoothLean)<.012 ? .012 : bot.smoothLean;
      world.step(dt,{throttle:bot.smoothThrottle,brake:bot.smoothBrake,lean:outLean,pump:bot.stuck>1.2 && bot.stuck%1<.16});
      world.drainEvents();
      const tel=world.getTelemetry();
      bot.x=bot.grid+tel.distanceM;
      bot.finished=!tel.crashed&&bot.x>=FINISH;
      bot.out=tel.gameOverReason==='OUT_OF_FUEL'||(tel.crashed&&world.getDeathAnimState().readyForGameOver);
    }
    this.place=1+this.opponents.filter(b=>b.finished||(!b.out&&b.x>playerX)).length;
    this.remaining=Math.max(0,Math.ceil(FINISH-playerX));
    this.complete=playerX>=FINISH;
  }
  visible(x:number,alpha:number):RacePose[]{
    return this.opponents.filter(b=>!b.out&&!b.finished&&Math.abs(b.x-x)<32).map(({world,name,paint,id,lane})=>({name,paint,id,lane,snap:world.getInterpolatedRenderSnapshot(alpha,false)}));
  }
}
