/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";
import type { GenericId as Id } from "convex/values";

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: {
  exampleWorkflows: {
    listMine: FunctionReference<
      "query",
      "public",
      {},
      Array<
        | {
            _creationTime: number;
            _id: Id<"exampleWorkflowRuns">;
            input: string;
            requestedBy: string;
            status: "inProgress";
            workflowId?: string;
          }
        | {
            _creationTime: number;
            _id: Id<"exampleWorkflowRuns">;
            completedAt: number;
            input: string;
            output: string;
            requestedBy: string;
            status: "completed";
            workflowId?: string;
          }
        | {
            _creationTime: number;
            _id: Id<"exampleWorkflowRuns">;
            errorTag:
              "ExampleWorkflows/InputRejectedError" | "Workflows/UnknownError";
            failedAt: number;
            input: string;
            requestedBy: string;
            serializedRawWorkflowError: string;
            status: "failed";
            workflowId?: string;
          }
      >
    >;
    start: FunctionReference<
      "mutation",
      "public",
      { input: string },
      Id<"exampleWorkflowRuns">
    >;
  };
  users: {
    me: FunctionReference<
      "query",
      "public",
      {},
      {
        _creationTime: number;
        _id: Id<"users">;
        deletedAt?: number;
        email: string;
        externalCreatedAt: number;
        externalId: string;
        externalUpdatedAt: number;
        firstName: string | null;
        identityTokenIdentifier: string;
        lastName: string | null;
        lastSignInAt: number | null;
        locale: string | null;
        profilePictureUrl: string | null;
      } | null
    >;
  };
};

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: {
  developmentSeeder: {
    seed: FunctionReference<"action", "internal", {}, null>;
  };
  exampleWorkflows: {
    exampleWorkflow: FunctionReference<
      "mutation",
      "internal",
      {
        args?: { runId: Id<"exampleWorkflowRuns"> };
        context?: any;
        docs?: "To call a workflow directly, nest its arguments: { args: { ...yourWorkflowArgs } }";
        generationNumber?: number;
        onComplete?: string;
        startAsync?: boolean;
        workflowId?: string;
      },
      | string
      | {
          kind: "complete";
          runResult:
            | { kind: "success"; returnValue: string }
            | { error: string; kind: "failed" }
            | { kind: "canceled" };
        }
    >;
    getRunInput: FunctionReference<
      "query",
      "internal",
      { runId: Id<"exampleWorkflowRuns"> },
      string
    >;
    greet: FunctionReference<"action", "internal", { input: string }, string>;
    handleExampleWorkflowComplete: FunctionReference<
      "mutation",
      "internal",
      {
        context: { runId: Id<"exampleWorkflowRuns"> };
        result:
          | { kind: "success"; returnValue: any }
          | { error: string; kind: "failed" }
          | { kind: "canceled" };
        workflowId: string;
      },
      null
    >;
    startExampleWorkflow: FunctionReference<
      "mutation",
      "internal",
      { runId: Id<"exampleWorkflowRuns"> },
      null
    >;
    terminalizeRun: FunctionReference<
      "mutation",
      "internal",
      {
        outcome:
          | { output: string; type: "completed" }
          | { serializedRawWorkflowError: string; type: "failed" }
          | { type: "canceled" };
        runId: Id<"exampleWorkflowRuns">;
      },
      null
    >;
  };
  users: {
    getOneByExternalId: FunctionReference<
      "query",
      "internal",
      { externalId: string },
      {
        _creationTime: number;
        _id: Id<"users">;
        deletedAt?: number;
        email: string;
        externalCreatedAt: number;
        externalId: string;
        externalUpdatedAt: number;
        firstName: string | null;
        identityTokenIdentifier: string;
        lastName: string | null;
        lastSignInAt: number | null;
        locale: string | null;
        profilePictureUrl: string | null;
      } | null
    >;
    getOneByIdentityTokenIdentifier: FunctionReference<
      "query",
      "internal",
      { identityTokenIdentifier: string },
      {
        _creationTime: number;
        _id: Id<"users">;
        deletedAt?: number;
        email: string;
        externalCreatedAt: number;
        externalId: string;
        externalUpdatedAt: number;
        firstName: string | null;
        identityTokenIdentifier: string;
        lastName: string | null;
        lastSignInAt: number | null;
        locale: string | null;
        profilePictureUrl: string | null;
      } | null
    >;
    notifyInvalidWorkOSUserSchema: FunctionReference<
      "action",
      "internal",
      { message: string; serializedError: string },
      null
    >;
    softDeleteByExternalId: FunctionReference<
      "mutation",
      "internal",
      { externalId: string },
      false | Id<"users">
    >;
    upsertFromWorkOS: FunctionReference<
      "mutation",
      "internal",
      {
        workosUser: {
          createdAt: string;
          email: string;
          emailVerified: boolean;
          externalId: string | null;
          firstName: string | null;
          id: string;
          lastName: string | null;
          lastSignInAt: string | null;
          locale: string | null;
          metadata: Record<string, string>;
          name: string | null;
          object: "user";
          profilePictureUrl: string | null;
          updatedAt: string;
        };
      },
      {
        _creationTime: number;
        _id: Id<"users">;
        deletedAt?: number;
        email: string;
        externalCreatedAt: number;
        externalId: string;
        externalUpdatedAt: number;
        firstName: string | null;
        identityTokenIdentifier: string;
        lastName: string | null;
        lastSignInAt: number | null;
        locale: string | null;
        profilePictureUrl: string | null;
      }
    >;
  };
  workosAuth: {
    authKitEvent: FunctionReference<
      "mutation",
      "internal",
      { data: Record<string, any>; event: string },
      null
    >;
  };
};

export declare const components: {
  workOSAuthKit: import("@convex-dev/workos-authkit/_generated/component.js").ComponentApi<"workOSAuthKit">;
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};
