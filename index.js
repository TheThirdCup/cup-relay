import {createHandoff} from './service.mjs';
import {registerHandoffBridge} from './bridge.mjs';
import {handoffSendTool,handoffReadTool,handoffOutlineTool} from './agent.mjs';

export const inject = ['credentials','webServer','connection.authentication','tools'];

export function apply(ctx) {
  const service=createHandoff(ctx.credentials);
  registerHandoffBridge(ctx,service.dispatch);
  ctx.effect(()=>ctx.tools.register(handoffSendTool(service)));
  ctx.effect(()=>ctx.tools.register(handoffReadTool(service)));
  ctx.effect(()=>ctx.tools.register(handoffOutlineTool(service)));
  ctx.effect(()=>{
    void service.boot().catch(()=>ctx.logger.warn('Cup Relay: local scheduler did not start'));
    return ()=>service.dispose();
  });
}
