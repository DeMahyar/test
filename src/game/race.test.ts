import test from 'node:test';
import assert from 'node:assert/strict';
import { Race, FINISH } from './race';
import { MotorcycleWorld } from '../physics/motorcycleWorld';
import { buildArcadePhysicsConfig } from '../physics/stages';
import { EndlessTerrainStream } from '../physics/terrain';

const stages=['countryside','forest','desert','tehran'] as const;
test('Suzuki shocks settle without sustained bouncing after a level drop',()=>{
  const world=new MotorcycleWorld(buildArcadePhysicsConfig({},'countryside',{},'suzuki1000'));
  for(const height of [1,3,5,8]){
    world.reset(height);
    const settled:number[]=[];
    for(let i=0;i<240;i++){
      world.step(1/60,{throttle:0,brake:0,lean:0,pump:false});
      if(i>=180)settled.push(world.getPhysicsDiagnostics().position.y);
    }
    const t=world.getTelemetry();
    assert.ok(!t.crashed&&t.frontGrounded&&t.rearGrounded);
    assert.ok(Math.max(...settled)-Math.min(...settled)<.02);
  }
});
test('Roads retain signs and pickups but no decorative props',()=>{
  for(const stage of stages){
    const stream=new EndlessTerrainStream(stage);
    stream.ensureGeneratedTo(1000);
    assert.ok(stream.collectibles.length>0);
    assert.ok(stream.props.every(p=>['signpost','stage_sign','highway_sign'].includes(p.kind)));
  }
});
test('Independent riders complete all courses and a late player ranks fourth',()=>{
  for(const stage of stages){
    const race=new Race(stage);
    assert.equal(new Set(race.opponents.map(o=>o.world)).size,3);
    for(let i=0;i<1800;i++)race.step(1/60,i*.1);
    assert.ok(race.opponents.every(o=>o.finished),stage);
    race.step(1/60,FINISH);
    assert.equal(race.place,4);
    assert.ok(race.complete);
  }
});
