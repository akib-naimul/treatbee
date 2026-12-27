import ApiStatus from "@/components/ApiStatus";

export default function Home() {
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="font-display text-4xl font-extrabold">Treatbee</h1>
      <p className="mt-1 text-base">Split bills with friends.</p>
      <ApiStatus />
    </main>
  );
}