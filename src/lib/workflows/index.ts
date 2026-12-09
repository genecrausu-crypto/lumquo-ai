import { registerWorkflows } from "@lovable.dev/workflows-sdk";
import { createVideoWorkflow } from "./create-video/workflow";

export default registerWorkflows({ workflows: [createVideoWorkflow] });
