export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1180px] animate-pulse flex-col gap-6 px-5 py-7 md:px-10" aria-busy="true" aria-label="Loading">
      <div className="h-10 w-72 rounded-xl bg-subtle" />
      <div className="h-24 rounded-[18px] bg-subtle" />
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[92px] rounded-2xl bg-subtle" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="h-80 rounded-[18px] bg-subtle" />
        <div className="h-80 rounded-[18px] bg-subtle" />
      </div>
    </div>
  );
}
