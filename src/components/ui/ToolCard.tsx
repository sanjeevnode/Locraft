import { Badge } from './Badge';
import { Icon, type IconName } from './Icon';

export type Category = 'image' | 'pdf' | 'document' | 'archive' | 'media' | 'text' | 'dev' | 'design' | 'everyday';
const CATEGORY_ICON: Record<Category, IconName> = { image: 'image', pdf: 'pdf', document: 'document', archive: 'archive', media: 'play', text: 'text', dev: 'code', design: 'pen', everyday: 'calculator' };

export interface ToolCardProps {
  category: Category;
  name: string;
  description?: string;
  formats?: string[];
  image?: string;
  href?: string;
  favorite?: boolean;
  onFavoriteChange?: (next: boolean) => void;
  isNew?: boolean;
  soon?: boolean;
  compact?: boolean;
  className?: string;
}

/** Dashboard card for one tool: illustrated tile, name, description, formats and favourite star. */
export function ToolCard({ category, name, description, formats = [], image, href = '#', favorite = false, onFavoriteChange, isNew, soon, compact, className }: ToolCardProps) {
  const tile = image
    ? <img className="lc-tile lc-tile--art" src={image} alt="" width={compact ? 44 : 56} height={compact ? 44 : 56} loading="lazy" decoding="async" />
    : <span className="lc-tile" aria-hidden="true"><Icon name={CATEGORY_ICON[category]} size={24} /></span>;
  const favBtn = (
    <button
      type="button" className="lc-tool__fav" aria-pressed={favorite ? 'true' : 'false'}
      aria-label={favorite ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      onClick={() => onFavoriteChange?.(!favorite)}
    >
      <Icon name="star" size={20} filled={favorite} />
    </button>
  );
  const tag = soon ? <Badge className="lc-tool__new">Soon</Badge> : isNew ? <Badge tone="accent" className="lc-tool__new">New</Badge> : null;
  const body = (
    <div className="lc-tool__body">
      <h3 className="lc-tool__name"><a className="lc-tool__link" href={href}>{name}</a></h3>
      {description ? <p className="lc-tool__desc">{description}</p> : null}
    </div>
  );
  if (compact) {
    return (
      <div className={['lc-tool', 'lc-tool--compact', soon && 'lc-tool--soon', className].filter(Boolean).join(' ')}>
        <div className="lc-tool__top">{tile}</div>
        {body}
        {tag}
        {favBtn}
      </div>
    );
  }
  return (
    <div className={['lc-tool', soon && 'lc-tool--soon', className].filter(Boolean).join(' ')}>
      <div className="lc-tool__top">
        {tile}
        <div className="lc-tool__actions">{tag}{favBtn}</div>
      </div>
      {body}
      {formats.length ? <div className="lc-tool__formats">{formats.slice(0, 3).map((f) => <Badge key={f} mono>{f}</Badge>)}</div> : null}
    </div>
  );
}
