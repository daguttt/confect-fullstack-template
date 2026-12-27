import { GroupSpec as GroupSpec_, Spec } from "@confect/core";
import developmentSeederSpec from "../developmentSeeder.spec";
import exampleWorkflowsSpec from "../exampleWorkflows.spec";
import usersSpec from "../users.spec";
import workosAuthSpec from "../workosAuth.spec";

/**
 * Function contract for the application, assembled from its group specs. Use it
 * to inspect the complete function tree without loading handler implementations
 * or evaluating the functions' schema factories.
 *
 * @category models
 */
const spec: Spec.Spec<{
  readonly developmentSeeder: GroupSpec_.NamedAt<typeof developmentSeederSpec, "developmentSeeder">;
  readonly exampleWorkflows: GroupSpec_.NamedAt<typeof exampleWorkflowsSpec, "exampleWorkflows">;
  readonly users: GroupSpec_.NamedAt<typeof usersSpec, "users">;
  readonly workosAuth: GroupSpec_.NamedAt<typeof workosAuthSpec, "workosAuth">;
}> = Spec.fromGroups({
  ["developmentSeeder"]: developmentSeederSpec,
  ["exampleWorkflows"]: exampleWorkflowsSpec,
  ["users"]: usersSpec,
  ["workosAuth"]: workosAuthSpec,
}) as typeof spec;

export default spec;
