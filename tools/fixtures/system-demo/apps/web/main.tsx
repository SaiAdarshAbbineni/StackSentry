import { message } from "@demo/shared";

export async function loadStatus() {
  return fetch("http://127.0.0.1:5000/status");
}

export function App() {
  return <h1>{message}</h1>;
}
