import { synchronize } from "../../src/server/monitor";

export default async () => {
  await synchronize(undefined, true);
};

export const config = { schedule: "*/5 * * * *" };
