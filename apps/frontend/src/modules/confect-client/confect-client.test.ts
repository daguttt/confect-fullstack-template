// @vitest-environment jsdom
import { ConvexError } from 'convex/values';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Id } from '@repo/backend/id';
import refs from '@repo/backend/refs';

import {
  ConfectClient,
  ConfectClientError,
  answerRef,
  getConvexClient,
  layerFake,
} from './index';

const { start } = refs.public.exampleWorkflows;
const RUN_ID = Id('exampleWorkflowRuns').make('run_1');

const startRun = (layer: Layer.Layer<ConfectClient>, input = 'Ada') =>
  Effect.gen(function* () {
    const client = yield* ConfectClient;
    return yield* client.mutation(start, { input });
  }).pipe(Effect.provide(layer));

/** The one connection every layer shares; the spy keeps its socket closed. */
const stubMutation = () => vi.spyOn(getConvexClient(), 'mutation');

const onSkewSuspected = vi.fn();
window.addEventListener('app-updates:version-skew-suspected', onSkewSuspected);

afterEach(() => {
  vi.restoreAllMocks();
  onSkewSuspected.mockReset();
});

describe('ConfectClient.layer', () => {
  it('sends the args to Convex and answers with the decoded return', async () => {
    const mutation = stubMutation().mockResolvedValue(RUN_ID);

    const runId = await Effect.runPromise(startRun(ConfectClient.layer));

    expect(runId).toBe(RUN_ID);
    expect(mutation.mock.calls[0]?.[1]).toEqual({ input: 'Ada' });
    expect(onSkewSuspected).not.toHaveBeenCalled();
  });

  it('fails with the declared backend error, which suspects no newer build', async () => {
    stubMutation().mockRejectedValue(
      new ConvexError({ _tag: 'Authentication/NoUserIdentityFoundError' })
    );

    const error = await Effect.runPromise(
      Effect.flip(startRun(ConfectClient.layer))
    );

    expect(error._tag).toBe('Authentication/NoUserIdentityFoundError');
    expect(onSkewSuspected).not.toHaveBeenCalled();
  });

  it('wraps an undeclared refusal and has the app look for a newer build', async () => {
    const refusal = new Error(
      '[CONVEX M(exampleWorkflows:start)] Server Error'
    );
    stubMutation().mockRejectedValue(refusal);

    const error = await Effect.runPromise(
      Effect.flip(startRun(ConfectClient.layer))
    );

    expect(error).toBeInstanceOf(ConfectClientError);
    expect(error).toMatchObject({ cause: refusal });
    expect(onSkewSuspected).toHaveBeenCalledOnce();
  });

  it('dies on a reply this build cannot decode and has the app look for a newer build', async () => {
    stubMutation().mockResolvedValue(42);

    const exit = await Effect.runPromiseExit(startRun(ConfectClient.layer));

    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(onSkewSuspected).toHaveBeenCalledOnce();
  });
});

describe('layerFake', () => {
  it('answers a ref with decoded args and returns', async () => {
    const respond = vi.fn(() => Effect.succeed(RUN_ID));

    const runId = await Effect.runPromise(
      startRun(layerFake([answerRef(start, respond)]), 'Grace')
    );

    expect(runId).toBe(RUN_ID);
    expect(respond).toHaveBeenCalledExactlyOnceWith({ input: 'Grace' });
  });

  it('passes on the failure an answer gives', async () => {
    const failure = new ConfectClientError({ cause: new Error('offline') });

    const error = await Effect.runPromise(
      Effect.flip(
        startRun(layerFake([answerRef(start, () => Effect.fail(failure))]))
      )
    );

    expect(error).toBe(failure);
  });

  it('names the function nobody gave an answer for', async () => {
    await expect(Effect.runPromise(startRun(layerFake([])))).rejects.toThrow(
      'The fake ConfectClient has no answer for exampleWorkflows:start'
    );
  });
});
