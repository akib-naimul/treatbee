export default function Home() {
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="font-display text-4xl font-extrabold">Treatbee</h1>
      <p className="mt-1 text-base">Split bills with friends.</p>

      {/* Sample numbers, only to check the colours and fonts. */}
      <section className="mt-8 rounded-2xl bg-sun p-5">
        <p className="font-semibold">You get</p>
        <p className="font-display text-6xl font-extrabold">৳2,430</p>
      </section>

      <p className="mt-6 border-t border-line pt-4 font-semibold text-get">Rafi gets ৳6,680</p>
      <p className="mt-2 font-semibold text-owe">Nusrat owes ৳4,920</p>
    </main>
  );
}