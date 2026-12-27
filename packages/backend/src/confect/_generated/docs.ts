import type { Document } from "@confect/server";
import type schemaDefinition from "./schema";

/**
 * Decoded document from `exampleWorkflowRuns`, including the system fields `_id` and
 * `_creationTime`.
 *
 * @category models
 */
export type ExampleWorkflowRunsDoc = Document.Document<typeof schemaDefinition, "exampleWorkflowRuns">;
/**
 * Decoded document from `users`, including the system fields `_id` and
 * `_creationTime`.
 *
 * @category models
 */
export type UsersDoc = Document.Document<typeof schemaDefinition, "users">;

/**
 * Map from application table names to the decoded document types returned by the
 * database services. System tables are not included.
 *
 * @category models
 */
export interface Docs {
  exampleWorkflowRuns: ExampleWorkflowRunsDoc;
  users: UsersDoc;
}
