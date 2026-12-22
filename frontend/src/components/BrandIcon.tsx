import { clsx } from 'clsx';

export function BrandIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 387 387"
      fillRule="evenodd"
      clipRule="evenodd"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <circle cx="194" cy="194" r="183" fill="var(--brand-base, #11161f)" />
      <path
        fill="var(--brand-mid, #249bb3)"
        fillRule="nonzero"
        d="M366 194c0,-48 -20,-91 -51,-122 -31,-31 -74,-50 -121,-50 -48,0 -91,19 -122,50 -31,31 -50,74 -50,122 0,47 19,90 50,121 31,31 74,51 122,51 47,0 90,-20 121,-51 31,-31 51,-74 51,-121zm-36 -137c36,35 57,83 57,137 0,53 -21,101 -57,136 -35,36 -83,57 -136,57 -54,0 -102,-21 -137,-57 -35,-35 -57,-83 -57,-136 0,-54 22,-102 57,-137 35,-35 83,-57 137,-57 53,0 101,22 136,57z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        fillRule="nonzero"
        d="M95 118c3,-2 7,-4 11,-5 1,0 2,0 4,0 5,0 11,2 15,6 4,4 8,9 10,16l18 64 19 -66c1,-5 3,-9 6,-12 2,-3 5,-5 8,-6 3,-1 6,-2 9,-2 5,0 9,2 13,5 4,4 7,9 9,15l19 66 18 -64c2,-7 5,-12 10,-16 4,-4 10,-6 15,-6 2,0 4,0 6,1 2,0 5,1 9,4 3,2 6,6 8,9 2,4 3,8 3,12 0,1 0,3 0,4l-29 105c-5,18 -17,28 -34,28 -7,0 -13,-2 -19,-7 -6,-4 -10,-10 -13,-17l-16 -51 -16 51c-2,7 -6,13 -12,17 -6,5 -12,7 -20,7 -17,0 -28,-10 -33,-28l-29 -105c0,-1 0,-3 0,-4 0,-4 1,-8 3,-12 2,-3 4,-6 8,-9z"
      />
    </svg>
  );
}

export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={clsx('brand-wordmark', className)}>
      <span className="brand-wordmark__prefix">Cyber</span>
      <span className="brand-wordmark__suffix">Words</span>
    </span>
  );
}
