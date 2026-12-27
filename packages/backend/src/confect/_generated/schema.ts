import { DatabaseSchema as DatabaseSchema_ } from "@confect/server";

import exampleWorkflowRunsTable from "./tables/exampleWorkflowRuns";
import usersTable from "./tables/users";

/**
 * Registry of all application table handles. Import its type when a service or
 * helper needs the full database model.
 *
 * **Gotchas**
 *
 * A value import loads every table module. In handlers, import individual handles
 * from `_generated/tables` instead.
 *
 * @category schemas
 */
const databaseSchema: DatabaseSchema_.DatabaseSchema<{
  readonly exampleWorkflowRuns: typeof exampleWorkflowRunsTable;
  readonly users: typeof usersTable;
}> = DatabaseSchema_.make({
  exampleWorkflowRuns: exampleWorkflowRunsTable,
  users: usersTable,
});

export default databaseSchema;
