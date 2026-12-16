import { HARNESS_METHODS, TODO_NOTIFICATIONS } from "@zomfy/protocol";
import type { HandlerContext } from "./handler-context.ts";

export function registerTodoHandlers({ handle, broadcast, services, todos, folders }: HandlerContext): void {
  const changed = async () => broadcast(TODO_NOTIFICATIONS.todosChanged, await todos.list());

  handle(HARNESS_METHODS.todosList, async () => todos.list());
  handle(HARNESS_METHODS.todoAdd, async (p) => {
    const item = await todos.add(p);
    await changed();
    return item;
  });
  // Something of this host's own (a workflow run that failed): linked to it by this host's id.
  services.addTodo = async (text, link) => {
    await todos.add({ text, link: { ...link, hostId: folders.identity.id } });
    await changed();
  };
  handle(HARNESS_METHODS.todoUpdate, async (p) => {
    const item = await todos.update(p.id, p.patch ?? {});
    await changed();
    return item;
  });
  handle(HARNESS_METHODS.todoRemove, async (p) => {
    await todos.remove(p.id);
    await changed();
    return {};
  });
}
