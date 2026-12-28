import { describe, expect, it } from 'vitest';
import { isRelevantNews } from '../server/collectors/news/dedup';
import { isAboutVietnam, isBusiness, isWorld } from '../client/src/components/right-panel/TopicNewsSection';

describe('Trong nước', () => {
  it('goes by where the story happens, not who reports it', () => {
    expect(isAboutVietnam({ source: 'VnExpress Tin mới', title: 'Cháy lớn ở Hà Nội, lửa lan nhiều nhà xưởng' })).toBe(true);
    expect(isAboutVietnam({ source: 'VnExpress Tin mới', title: 'Vietnam opens its largest LNG terminal' })).toBe(true);
    expect(isAboutVietnam({ source: 'VnExpress Tin mới', title: 'Ukraine lần đầu dùng tên lửa đánh trúng mục tiêu trên đất Nga' })).toBe(false);
    expect(isAboutVietnam({ source: 'VnExpress Tin mới', title: 'Thuế quan mới của Mỹ' })).toBe(false);
    expect(isAboutVietnam({ source: 'Tuổi Trẻ Thời sự', title: 'Phát hiện người đàn ông tử vong trong phòng ngủ' })).toBe(true);
  });
});

describe('Kinh doanh and Thế giới', () => {
  it('reads the section of a Vietnamese outlet feed', () => {
    expect(isBusiness({ category: 'vietnam', source: 'Thanh Niên Kinh tế' })).toBe(true);
    expect(isWorld({ category: 'vietnam', source: 'VTV Thế giới' })).toBe(true);
    expect(isBusiness({ category: 'vietnam', source: 'VTV Xã hội' })).toBe(false);
  });
});

describe('home-news sections', () => {
  it('skip the topic filter', () => {
    const item = { id: 'x', title: 'Họa sỹ trẻ sáng tạo tranh trái cây độc đáo', url: 'https://example.vn/a', category: 'vietnam' as const, publishedAt: 0 };
    expect(isRelevantNews({ ...item, source: 'VnExpress Thời sự' })).toBe(true);
    expect(isRelevantNews({ ...item, source: 'VnExpress Tin mới' })).toBe(false);
  });
});
