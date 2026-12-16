import { execute } from "../../../../lib/live-server";
export async function POST(request: Request) {
  return execute(request);
}
