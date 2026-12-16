import { notFound } from "next/navigation";
import { ChefLab } from "./chef-lab";

/** Development only: Chef on a bare input bar, with a button for every move. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ChefLab />;
}
