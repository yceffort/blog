// 탭 바. 선택된 탭 아래로 인디케이터(2px 막대)를 옮기고, 선택된 탭이 가운데 오도록 스크롤한다.
(function () {
  const { createElement: h, useEffect, useLayoutEffect, useRef } = React;

  function TabBar({ active, tabs, onSelect }) {
    const barRef = useRef(null);
    const indicatorRef = useRef(null);
    const tabRefs = useRef([]);

    useLayoutEffect(() => {
      const bar = barRef.current;
      const tab = tabRefs.current[active];
      const left = tab.offsetLeft;
      const width = tab.offsetWidth;

      const center = left + width / 2 - bar.clientWidth / 2;
      bar.scrollTo({ left: center, behavior: 'smooth' });
      indicatorRef.current.style.transform = `translateX(${left}px) scaleX(${width})`;
    }, [active, tabs]);

    const activeRef = useRef(active);
    activeRef.current = active;

    // 탭의 크기가 바뀌면 인디케이터를 다시 맞춘다
    useEffect(() => {
      const observer = new ResizeObserver(() => {
        const tab = tabRefs.current[activeRef.current];
        indicatorRef.current.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`;
      });
      tabRefs.current.forEach(tab => observer.observe(tab));
      return () => observer.disconnect();
    }, [tabs]);

    return h(
      'div',
      { ref: barRef, className: 'bar' },
      h(
        'div',
        { className: 'tabs', role: 'tablist' },
        tabs.map((label, index) =>
          h(
            'a',
            {
              key: label,
              ref: node => {
                tabRefs.current[index] = node;
              },
              className: 'tab',
              role: 'tab',
              'aria-selected': active === index,
              onClick: () => onSelect(index),
            },
            h('span', { className: 'label' }, label),
          ),
        ),
        h('span', { ref: indicatorRef, className: 'indicator', 'aria-hidden': true }),
      ),
    );
  }

  window.TabBar = TabBar;
})();
