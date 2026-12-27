/* eslint-disable */
/**
 * Generated data model types.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type {
  DocumentByName,
  TableNamesInDataModel,
  SystemTableNames,
  AnyDataModel,
} from "convex/server";
import type { GenericId } from "convex/values";

/**
 * A type describing your Convex data model.
 *
 * This type includes information about what tables you have, the type of
 * documents stored in those tables, and the indexes defined on them.
 *
 * This type is used to parameterize methods like `queryGeneric` and
 * `mutationGeneric` to make them type-safe.
 */

export type DataModel = {
  exampleWorkflowRuns: {
    document:
      | {
          input: string;
          requestedBy: string;
          status: "inProgress";
          workflowId?: string;
          _id: Id<"exampleWorkflowRuns">;
          _creationTime: number;
        }
      | {
          completedAt: number;
          input: string;
          output: string;
          requestedBy: string;
          status: "completed";
          workflowId?: string;
          _id: Id<"exampleWorkflowRuns">;
          _creationTime: number;
        }
      | {
          errorTag:
            "ExampleWorkflows/InputRejectedError" | "Workflows/UnknownError";
          failedAt: number;
          input: string;
          requestedBy: string;
          serializedRawWorkflowError: string;
          status: "failed";
          workflowId?: string;
          _id: Id<"exampleWorkflowRuns">;
          _creationTime: number;
        };
    fieldPaths:
      | "_creationTime"
      | "_id"
      | "completedAt"
      | "errorTag"
      | "failedAt"
      | "input"
      | "output"
      | "requestedBy"
      | "serializedRawWorkflowError"
      | "status"
      | "workflowId";
    indexes: {
      by_id: ["_id"];
      by_creation_time: ["_creationTime"];
      by_requestedBy: ["requestedBy", "_creationTime"];
    };
    searchIndexes: {};
    vectorIndexes: {};
  };
  users: {
    document: {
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
      _id: Id<"users">;
      _creationTime: number;
    };
    fieldPaths:
      | "_creationTime"
      | "_id"
      | "deletedAt"
      | "email"
      | "externalCreatedAt"
      | "externalId"
      | "externalUpdatedAt"
      | "firstName"
      | "identityTokenIdentifier"
      | "lastName"
      | "lastSignInAt"
      | "locale"
      | "profilePictureUrl";
    indexes: {
      by_id: ["_id"];
      by_creation_time: ["_creationTime"];
      by_email: ["email", "_creationTime"];
      by_externalId: ["externalId", "_creationTime"];
      by_identityTokenIdentifier: ["identityTokenIdentifier", "_creationTime"];
    };
    searchIndexes: {};
    vectorIndexes: {};
  };
};

/**
 * The names of all of your Convex tables.
 */
export type TableNames = TableNamesInDataModel<DataModel>;

/**
 * The type of a document stored in Convex.
 *
 * @typeParam TableName - A string literal type of the table name (like "users").
 */
export type Doc<TableName extends TableNames> = DocumentByName<
  DataModel,
  TableName
>;

/**
 * An identifier for a document in Convex.
 *
 * Convex documents are uniquely identified by their `Id`, which is accessible
 * on the `_id` field. To learn more, see [Document IDs](https://docs.convex.dev/using/document-ids).
 *
 * Documents can be loaded using `db.get(tableName, id)` in query and mutation functions.
 *
 * IDs are just strings at runtime, but this type can be used to distinguish them from other
 * strings when type checking.
 *
 * @typeParam TableName - A string literal type of the table name (like "users").
 */
export type Id<TableName extends TableNames | SystemTableNames> =
  GenericId<TableName>;
