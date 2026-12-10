/** Wallet logo (same image as the mobile app) on a soft tile, with the app name. */
export function Logo({ small, iconOnly }: { small?: boolean; iconOnly?: boolean }) {
  const tile = small ? 'h-9 w-9 rounded-xl' : 'h-12 w-12 rounded-2xl';
  const img = small ? 22 : 30;
  return (
    <span className="inline-flex items-center gap-2.5 font-bold">
      <span className={`inline-flex items-center justify-center bg-tint ${tile}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/wallet.png" alt="" width={img} height={img} />
      </span>
      {!iconOnly && (
        <span className={`leading-none ${small ? 'text-base' : 'text-xl'}`}>
          ProofChain<span className="block text-[10px] font-semibold tracking-[0.18em] text-muted uppercase">Wallet</span>
        </span>
      )}
    </span>
  );
}
