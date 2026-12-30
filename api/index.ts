import { directory, page } from "../server/pages.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/") return await directory(url.searchParams);
      return page(
        "Page not found",
        { message: "This page does not exist." },
        404,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.name : "Request failed");
      return page(
        "Something went wrong",
        { message: "Please try again in a moment." },
        500,
      );
    }
  },
};
