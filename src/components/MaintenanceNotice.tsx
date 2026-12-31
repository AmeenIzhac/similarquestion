import { Wrench } from 'lucide-react';

export function MaintenanceNotice() {
  return (
    <div
      role="status"
      data-testid="maintenance-notice"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        width: 'fit-content',
        margin: '0 auto',
        padding: '10px 18px',
        backgroundColor: '#FFF6E5',
        border: '1px solid #F5DDAE',
        borderRadius: 'var(--radius-md)',
        color: '#6B4A00',
        fontSize: '14px',
        fontWeight: 500,
        lineHeight: 1.45,
        textAlign: 'left',
      }}
    >
      <Wrench size={17} style={{ flexShrink: 0 }} aria-hidden />
      <span>We're doing some maintenance, so search is off for now. Back soon, insha'Allah.</span>
    </div>
  );
}
